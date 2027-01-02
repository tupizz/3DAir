// A comparison for a second GPU. Only counters go to disk. A fixed
// comparison prepares open responses locally and discards them at exit.
import {mkdirSync,mkdtempSync,readdirSync,rmSync,symlinkSync,writeFileSync,copyFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cpus,loadavg,platform,release,totalmem} from 'node:os'
import {parseArgs} from 'node:util'
import {paired} from './scenery-pairs.mjs'
import {createHash} from 'node:crypto'
import {compile} from './build-scenery.mjs'
import {controls} from './scenery-controls.mjs'
import {replay} from './scenery-replay.mjs'

const cameras={
 manhattan:'RPA5753&t=132&bearing=-52&elevation=8',
 newark:'UAL441&t=348&bearing=0&elevation=8',
 colorado:'DAL1420&t=86&bearing=-48&elevation=19'
}
export function schedule(args){
 const {values:v}=parseArgs({args,options:{
  matrix:{type:'boolean'},cesium:{type:'boolean'},play:{type:'boolean'},fixed:{type:'boolean'},
  city:{type:'string'},resolution:{type:'string'},pairs:{type:'string',default:'1'}
 }})
 const {city='manhattan',resolution='1080p',matrix}=v
 if(v.fixed&&v.cesium)throw Error('Only Open Scenery sources support --fixed.')
 if(!Object.hasOwn(cameras,city)||!['1080p','4k'].includes(resolution)||!/^(?:[1-9]|10)$/.test(v.pairs)||
  matrix&&(v.city||v.resolution))throw Error('Use --matrix or one city and resolution. Choose 1 to 10 pairs.')
 const engines=['open','webgpu','ground']
 if(v.cesium)engines.push('cesium')
 const list=[]
 for(let round=1;round<=Number(v.pairs);round++){
  for(const place of matrix?Object.keys(cameras):[city]){
   for(const size of matrix?['1080p','4k']:[resolution]){
    // The partial view has no globe. Keep controls adjacent and
    // alternate the order of each comparison on consecutive rounds.
    for(const variant of round%2?engines:engines.toReversed()){
     const engine=variant==='ground'?'open':variant
     const groundOnly=variant==='ground'||variant==='webgpu'
     list.push({city:place,resolution:size,globe:false,round,engine,variant,groundOnly,play:!!v.play,fixed:!!v.fixed})
    }
   }
  }
 }
 return list
}

export function networkDelta(now,previous={}){
 return Object.fromEntries(Object.entries(now).map(([k,v])=>[k,v===null?null:v-(previous[k]??0)]))
}

// Keep repeat identities only for open sources, in memory, for one visit.
// Count finished responses. Partial, aborted bodies have no known size.
function traffic(context,photo){
 const tasks=new Set(),seen=new Set()
 const count={bytes:0,cached:0,unavailable:0,responses:0,failed:0,aborted:0,repeat:photo?null:0,repeatBytes:photo?null:0}
 let forbidden=false
 const scenery=req=>{
  const {hostname:h,pathname:p}=new URL(req.url())
  const ion=h==='tile.googleapis.com'||/(^|\.)cesium\.(com|io)$/.test(h)
  if(ion&&!photo)forbidden=true
  return ion||h==='127.0.0.1'&&/^\/_flight\/|^\/api\/(canopy|roads)$|^\/data\/(shore|coasts|night)\//.test(p)||
   /^(tiles\.mapterhorn\.com|basemap\.nationalmap\.gov|maps\.nj\.gov|overturemaps-extras-.*\.amazonaws\.com)$/.test(h)
 }
 context.on('requestfailed',req=>{if(scenery(req))count.aborted++})
 context.on('response',r=>{if(scenery(r.request())&&r.status()>=400)count.failed++})
 context.on('requestfinished',req=>{
  if(!scenery(req))return
  count.responses++
  const task=req.sizes().then(({responseHeadersSize:h,responseBodySize:b})=>{
   if(h<0||b<0){count.unavailable++;return}
   const size=h+b
   if(!size){count.cached++;return}
   count.bytes+=size
   if(photo)return
   const key=req.url()+' '+(req.headers().range??'')
   if(seen.has(key)){count.repeat++;count.repeatBytes+=size}
   seen.add(key)
  }).catch(()=>count.unavailable++).finally(()=>tasks.delete(task))
  tasks.add(task)
 })
 return async()=>{
  await Promise.all([...tasks])
  if(forbidden)throw Error('Unexpected provider')
  return {...count}
 }
}

function observe({globe,groundOnly}){
 localStorage.setItem('3dair.overview',globe?'on':'off')
 const q=window.measureFlight={groundOnly}
 const now=()=>performance.now()
 const percentile=(a,p)=>a.length?a.toSorted((x,y)=>x-y)[Math.ceil(a.length*p)-1]:null
 let last,frames,seen,peak,heap,start,quiet,terrain
 q.reset=()=>{
  start=now()
  last=quiet=q.ready=null
  peak=heap=0
  seen=new WeakMap()
  terrain=new WeakMap()
  frames=[]
 }
 q.reset()
 start=0
 function tick(){
  requestAnimationFrame(tick)
  const {world:w,active:a}=window.airQA??{}
  if(!w?.scene)return
  if(!q.bound){
   q.bound=true
   if(w.surface){
    const draw=w.surface.render
    w.surface.render=function(renderer,view,inset,sun){
     const value=draw.call(this,renderer,view,inset,sun)
     if(!inset){
      const time=now()-start
      for(const tile of this.selection)if(!tile.base&&!terrain.has(tile))terrain.set(tile,time)
     }
     return value
    }
   }
   const render=w.aircraft.render
   w.aircraft.render=function(...args){
    const value=render.apply(this,args)
    if(airQA.active?.flying)q.aircraft??=now()
    return value
   }
  }
  const t=now(),s=w.surface,m=w.photo,o=w.overview
  peak=Math.max(peak,s?.memoryBytes??m?.totalMemoryUsageInBytes??0)
  heap=Math.max(heap,performance.memory?.usedJSHeapSize??0)
  for(const token of w.activity?.main??[])if(!seen.has(token))seen.set(token,t-start)
  if(!a?.flying||a.progress<1||!w.last)return
  if(last)frames.push(t-last)
  last=t
  const aligned=Math.abs(((w.target.a-w.cam.a+540)%360)-180)<.05
  const complete=m?m.tilesLoaded&&!m.statistics.numberOfPendingRequests&&!m.statistics.numberOfTilesProcessing:s?.settled&&!s.pending
  const overhead=globe?o?.active&&o.settled:!o?.active
  if(!aligned||!complete||!overhead||!w.activity?.main.size)quiet=q.ready=null
  else quiet??=t
  if(quiet&&t-quiet>=550)q.ready=quiet-start
 }
 requestAnimationFrame(tick)
 q.read=()=>{
  const w=airQA.world,scene=w.scene
  const gl=w.aircraft.renderer.getContext()
  const debug=gl.getExtension('WEBGL_debug_renderer_info')
  const activity=w.activity?.read()
  const times=Array.from(w.activity?.main??[],t=>seen.get(t)).filter(Number.isFinite)
  const detail95=times.length===activity?.main?percentile(times,.95):null
  const ground=w.surface?.selection.filter(t=>!t.base)??[]
  const sharp=ground.map(t=>terrain.get(t)).filter(Number.isFinite)
  const terrain95=sharp.length===ground.length?percentile(sharp,.95):null
  const cells=w.engine==='cesium'?null:w.surface.selection.map(t=>{
   const {x,y,z}=t.base??t
   return [t.tree?'trees':t.base?'buildings':'ground',x,y,z].join('/')
  }).sort()
  const stats=scene.gpu&&scene.stats
  const gpu=stats&&{
   wasmBytes:stats.wasmBytes,readMs:stats.wasmRead,compileMs:stats.wasmCompile,pipelineMs:stats.shaderSetup,
   uploadedBytes:stats.uploaded,uniformBytes:stats.uniformBytes,maxTransfer:stats.maxTransfer,
   peakBufferAndTextureBytes:stats.peakBytes,draws:stats.draws,timedPasses:stats.passes?.length
  }
  return {cells,engine:w.engine,elapsed:now()-start,settled:q.ready,firstAircraft:q.aircraft??null,detail95,terrain95,
   aircraftBuffer:[gl.drawingBufferWidth,gl.drawingBufferHeight],
   activeGlobe:!!w.overview?.active,radius:w.overview?.radiusScale,paint:w.aircraft.painted,
   buffer:[scene.drawingBufferWidth??scene.canvas.width,scene.drawingBufferHeight??scene.canvas.height],
   camera:{a:w.cam.a,e:w.cam.e,z:w.cam.z},clearance:w.last.agl,
   renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,
   frameMedian:percentile(frames,.5),frame95:percentile(frames,.95),worst:percentile(frames,1),
   long:frames.filter(x=>x>=50),frames:frames.length,peakScene:peak||null,peakHeap:heap||null,
   activity,newTiles:activity&&activity.main-activity.reused-activity.again,
   credits:!!document.getElementById('credits')?.innerText,failed:w.surface?.failed??w.failedTiles??0,
   lost:w.lost,gpu}
 }
}

export function validFrame(job,p,settle=true){
 const pixels=job.resolution==='4k'?'3840,2160':'1920,1080'
 if(p.engine!==job.engine||p.lost||p.failed||p.net.failed||!p.credits||!p.paint||
  p.activeGlobe!==job.globe||p.buffer.join()!==pixels||p.aircraftBuffer.join()!==pixels||
  !p.renderer||/swiftshader|llvmpipe|software rasterizer/i.test(p.renderer))return false
 if(job.engine==='webgpu'&&!(p.gpu?.draws>0&&p.gpu.wasmBytes>0))return false
 if(!!p.firstAircraft===job.groundOnly)return false
 return !settle||!!(p.activity?.main&&p.detail95&&(job.engine==='cesium'||p.terrain95))
}

export async function visit(browser,origin,job){
 const photo=job.engine==='cesium'
 const page=await browser.newPage({viewport:{width:1536,height:864},deviceScaleFactor:1})
 const totals=traffic(page.context(),photo)
 const result={...job,load:loadavg(),browser:browser.version(),phases:{}}
 let prior,errors=0
 page.on('pageerror',()=>errors++)
 const record=async(name,settle=true)=>{
  if(settle)await page.waitForFunction(()=>measureFlight.ready,null,{timeout:70000})
  const p=await page.evaluate(()=>measureFlight.read())
  if(!photo&&p.cells)p.selection=createHash('sha256').update(JSON.stringify(p.cells)).digest('hex')
  delete p.cells
  const count=await totals()
  p.net=networkDelta(count,prior)
  prior=count
  if(errors||!validFrame(job,p,settle))throw Error('Invalid or incomplete flight')
  if(name==='play')p.mbPerMinute=.06*p.net.bytes/p.elapsed
  result.phases[name]=p
  return p
 }
 try{
  await page.addInitScript(observe,job)
  const url='/?replay='+cameras[job.city]+'&pause=1&weather=off&sun=day&tiles=1&globeRadius=1'+
   '&resolution='+job.resolution+'&engine='+job.engine+'&terrain='+(photo?'photo':'terrain')
  await page.goto(origin+url,{waitUntil:'domcontentloaded'})
  await record('entry')
  if(job.engine==='webgpu'){
   result.adapter=await page.evaluate(async()=>{
    const a=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
    return {vendor:a.info.vendor,architecture:a.info.architecture,software:a.info.isFallbackAdapter}
   })
   if(result.adapter.software)throw Error('Software adapter')
  }
  for(const [phase,direction] of [['turn','away'],['return','back']]){
   await page.evaluate(()=>document.getElementById('tileTest').addEventListener('click',measureFlight.reset,{once:true,capture:true}))
   await page.locator('#tileTest').click()
   if((await record(phase)).activity.phase!==direction)throw Error('Turn unavailable')
  }
  if(!job.play)return result
  await page.keyboard.press('t')
  await page.waitForFunction(()=>!airQA.world.activity)
  await page.evaluate(()=>measureFlight.reset())
  await page.waitForTimeout(4000)
  await record('idle',false)
  await page.evaluate(()=>document.getElementById('pause').addEventListener('click',measureFlight.reset,{once:true,capture:true}))
  await page.locator('#pause').click()
  await page.waitForFunction(()=>!airQA.active.paused)
  await page.waitForTimeout(8000)
  await record('play',false)
  return result
 }finally{await page.close()}
}

// The test build exposes the same object as the local development server.
// Use the regular production chunks. Public inputs stay in their original
// directory, including the fleet, instead of copying them for every test.
export async function serve(dir,cesium=false,data){
 if(cesium&&data)throw Error('Use live delivery for Cesium.')
 process.env.AIR_WEBGPU='1'
 const {build,preview}=await import('vite')
 const options={build:{outDir:dir,copyPublicDir:false},logLevel:'error'}
 await build({...options,plugins:[controls()],worker:{plugins:()=>[controls(),data?.worker]}})
 for(const entry of readdirSync('public',{withFileTypes:true})){
  const from=resolve('public',entry.name),to=resolve(dir,entry.name)
  if(entry.isDirectory())symlinkSync(from,to,'junction')
  else copyFileSync(from,to)
 }
 const headers=data?{'Content-Security-Policy':"connect-src 'self' data: blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; frame-src 'none'"}:{}
 return preview({...options,plugins:[data?.server],preview:{host:'127.0.0.1',port:cesium?5183:0,strictPort:true,headers}})
}

async function compare(){
 const jobs=schedule(process.argv.slice(2))
 const cesium=jobs.some(j=>j.engine==='cesium')
 const data=jobs[0].fixed?replay():null
 if(!cesium)process.env.CESIUM_PREVIEW='off'
 await compile()
 const {chromium}=await import('playwright')
 const root='.local/qa'
 mkdirSync(root,{recursive:true})
 const out=mkdtempSync(resolve(root,'scenery-'))
 const dir=mkdtempSync(resolve('.local','comparison-build-'))
 const mode=data?'Fixed local responses, no load filter':'Live diagnostic, no load filter'
 const environment={mode,surface:'PR 26',revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  platform:platform(),release:release(),cpu:cpus()[0].model,memory:totalmem(),viewport:[1536,864],dpr:1}
 writeFileSync(resolve(out,'plan.json'),JSON.stringify({environment,jobs},null,2))
 console.log(mode+'. Globe closed. Reports in',out)
 console.log('Open draws the whole scene. WebGPU and ground draw only terrain and buildings.')
 const results=[]
 let server
 try{
  server=await serve(dir,cesium,data)
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  const fly=async job=>{
   const executablePath=process.env.BROWSER
   const args=['--enable-gpu','--mute-audio']
   if(platform()==='darwin')args.push('--use-angle=metal')
   if(data)args.push('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost')
   const browser=await chromium.launch({executablePath,channel:executablePath?undefined:'chromium',headless:true,args})
   try{
    const result=await visit(browser,origin,job)
    if(data?.summary().errors)throw Error('Incomplete open data')
    return result
   }finally{await browser.close()}
  }
  if(data){
   console.log('Preparing local responses. These visits do not count.')
   try{
    for(const job of jobs)if(job.round===1&&job.variant!=='ground')await fly(job)
    await data.seal()
    const {responses,errors}=data.summary()
    if(!responses||errors)throw Error('Missing open data')
    console.log(responses,'responses ready. No online fallback.')
   }catch{
    throw Error('Could not prepare the open data. Check hardware acceleration and provider availability.')
   }
  }
  for(const job of jobs){
   const {round,city,resolution,globe,variant}=job
   const label=[round,city,resolution,globe?'globe':'hidden',variant].join('-')
   const file=resolve(out,label+'.json')
   console.log('Starting',label)
   try{
    const result=await fly(job)
    writeFileSync(file,JSON.stringify(result,null,2))
    results.push(result)
    const {entry,turn,return:back,play}=result.phases
    console.table({entry,turn,back,...(play?{play}:{})},['settled','terrain95','frameMedian','frame95','peakScene','mbPerMinute'])
   }catch{
    // Browser exceptions can contain signed URLs. Never write their text.
    writeFileSync(file,JSON.stringify({...job,invalid:true}))
    throw Error('No valid result for '+label+'. Check hardware acceleration, access, credits and coverage.')
   }
  }
 }finally{
  await server?.close()
  if(data)writeFileSync(resolve(out,'sources.json'),JSON.stringify(data.summary(),null,2))
  rmSync(dir,{recursive:true,force:true})
  const comparisons=paired(results)
  writeFileSync(resolve(out,'paired.json'),JSON.stringify(comparisons,null,2))
  for(const {city,resolution,rounds,rejected,open,ground} of comparisons){
   console.log(city,resolution,rounds.length,'complete trios. Differences are WebGPU minus control.')
   if(rejected.length){
    console.warn('Unmatched rounds',rejected.join(', '))
    process.exitCode=1
   }
   for(const [control,stats] of Object.entries({open,ground})){
    console.log(control,'control')
    console.table(stats,['differences','mean','interval95'])
   }
  }
 }
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))await compare()
