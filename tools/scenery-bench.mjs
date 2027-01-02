// A separate loopback-only production build. Normal builds and their
// workers have neither these hooks nor a dependency on this tool.
import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {cpus,loadavg,platform,release,totalmem} from 'node:os'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {build,preview} from 'vite'
import config from '../vite.config.js'
import {trafficPlugin} from '../server/traffic.mjs'
import {observe} from './scenery-observer.mjs'
import {profileWorker,replaceOnce,splitTime} from './scenery-profile.mjs'

const flights={
 manhattan:'RPA5753&t=132&bearing=-52&elevation=8',
 newark:'UAL441&t=348&bearing=0&elevation=8',
 colorado:'DAL1420&t=86&bearing=-48&elevation=19'
}
const args=process.argv.slice(2)
const [city='manhattan',resolution='1080p',label='open']=args.filter(a=>!a.startsWith('--'))
const profile=args.includes('--profile'),globe=!args.includes('--hidden')
const trial=args.includes('--verify-mesh')?'verify':args.includes('--wasm')?'rust':false
const repeat=Number(args.find(a=>a.startsWith('--repeat='))?.split('=')[1]??1)
const viewport={width:1536,height:864}
if(!Object.hasOwn(flights,city)||!['1080p','4k'].includes(resolution)||!/^[\w-]+$/.test(label)||![1,2,3].includes(repeat)){
 throw Error('Use node tools/scenery-bench.mjs manhattan|newark|colorado 1080p|4k label [--entry] [--hidden] [--profile] [--repeat=3]')
}
const out=process.env.RUNS||'.local/qa/scenery'
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const host='127.0.0.1'
const query='?replay='+flights[city]+'&pause=1&sun=day&weather=off&engine=open&terrain=terrain&resolution='+resolution
const common={configFile:false,envFile:false,logLevel:'error',publicDir:false}
const {define}=config({mode:'production'})
define['import.meta.env.MESH_TRIAL']=JSON.stringify(trial)
mkdirSync(out,{recursive:true})
mkdirSync('.local',{recursive:true})
const outDir=mkdtempSync(resolve('.local/scenery-'))
const sample=()=>({utc:new Date().toISOString(),load:loadavg()})
const stopAt=Number(process.env.STOP_AT||Infinity)
const executablePath=process.env.BROWSER

async function prepare(){
 await build({...common,define,build:{outDir,copyPublicDir:false},
  plugins:[{name:'air-qa',enforce:'pre',transform(source,id){
   if(id.endsWith('/src/main.js'))return replaceOnce(source,'if(import.meta.env.DEV)window.airQA','window.airQA')
  }}],
  worker:{plugins:()=>profile?[profileWorker()]:[]}
 })
 for(const file of readdirSync('public'))symlinkSync(resolve('public',file),resolve(outDir,file))
 if(trial)copyFileSync(process.env.MESH_WASM,resolve(outDir,'building-mesh.wasm'))
 return preview({...common,build:{outDir},preview:{host,port:0,strictPort:true},
  plugins:[trafficPlugin({CESIUM_PREVIEW:'off',MODEL_REQUESTS_DB:':memory:'})]})
}

// Request sizes include completed headers and encoded bodies. The map,
// viewer, aircraft and aborted bodies do not contribute to the total.
function monitor(context,result){
 const jobs=new Set(),net={requests:0,responses:0,bytes:0,aborted:0,missing:0,errors:0}
 const scenery=req=>{
  const {hostname:h,pathname:p}=new URL(req.url())
  return h===host?/^\/api\/(canopy|roads)$|^\/data\/(shore|coasts|night)\//.test(p):
   /^(tiles\.mapterhorn\.com|basemap\.nationalmap\.gov|maps\.nj\.gov|overturemaps-extras-.*\.amazonaws\.com)$/.test(h)
 }
 context.on('request',req=>{
  if(scenery(req))net.requests++
  if(/^(.*\.)?cesium\.(com|io)$|^tile\.googleapis\.com$|^3dair\.org$/.test(new URL(req.url()).hostname))result.unexpected++
 })
 context.on('requestfailed',req=>{if(scenery(req))net.aborted++})
 context.on('response',res=>{if(scenery(res.request())&&res.status()>=400)net.errors++})
 context.on('requestfinished',req=>{
  if(!scenery(req))return
  const job=req.sizes().then(({responseBodySize:body,responseHeadersSize:headers})=>{
   if(body<0||headers<0)net.missing++
   net.bytes+=Math.max(0,body)+Math.max(0,headers)
   net.responses++
  }).catch(()=>net.missing++).finally(()=>jobs.delete(job))
  jobs.add(job)
 })
 return async()=>{await Promise.all([...jobs]);return {...net}}
}

async function trace(page,entry,file){
 const main=await page.evaluate(()=>{
  const {spans,messages,stores,gpu,timer,disjoint}=bench
  return {spans,messages,stores,gpu,timer,disjoint,origin:performance.timeOrigin}
 })
 const worker=page.workers().find(w=>w.url().includes('earth-worker'))
 const work=await worker.evaluate(()=>self.sceneryTrace())
 const delta=work.origin-main.origin
 const spans=main.spans
 for(const [lane,a,b,source] of work.spans)spans.push([lane,a+delta,b+delta,source])
 const sent=new Map(main.messages)
 for(const [id,,at] of work.jobs)if(sent.has(id))spans.push(['dispatch',sent.get(id),at+delta])
 const end=entry.settled
 const samples=main.gpu.filter(([at])=>at<end).map(([,ms])=>ms).sort((a,b)=>a-b)
 const gpuTime=p=>samples.length&&!main.disjoint?samples[Math.ceil(samples.length*p)-1]:null
 writeFileSync(file+'-trace.json',JSON.stringify({spans,stores:main.stores,gpu:main.gpu,jobs:work.jobs,vector:work.vector,delta}))
 return {total:splitTime(spans,0,end),tail:splitTime(spans,entry.arrival,end),
  gpuFrame50:gpuTime(.5),gpuFrame95:gpuTime(.95),gpuFrames:samples.length,
  vectorInBuildings:work.vector.reduce((sum,[at,ms])=>sum+(at+delta<end?ms:0),0),
  gpuTimer:main.timer,disjoint:!!main.disjoint,workerJobs:work.jobs.length}
}

async function run(origin,index){
 const file=resolve(out,[label,city,resolution,globe?'on':'off',index].join('-'))
 if(existsSync(file+'.json'))throw Error('Choose a fresh label')
 const result={revision,city,query,profile,trial,globe,viewport,dpr:1,platform:platform(),os:release(),
  cpu:cpus()[0].model,memory:totalmem(),start:sample(),errors:0,unexpected:0,phases:{}}
 const browser=await chromium.launch({executablePath,headless:true,args:[
  '--enable-gpu','--mute-audio','--disable-background-networking',
  ...(platform()==='darwin'?['--use-angle=metal']:[])
 ]})
 const timer=Number.isFinite(stopAt)?setTimeout(()=>browser.close(),Math.max(1,stopAt-Date.now())):null
 try{
  result.browser=browser.version()
  result.product=/brave/i.test(executablePath)?'Brave':executablePath?'Custom Chromium':'Playwright Chromium'
  const page=await browser.newPage({viewport,deviceScaleFactor:1,reducedMotion:'no-preference'})
  page.on('pageerror',()=>result.errors++)
  page.on('console',m=>{if(/shader error|validate_status false|GL_INVALID|WebGL: INVALID_/i.test(m.text()))result.errors++})
  const totals=monitor(page.context(),result)
  await page.addInitScript(observe,{profile,globe})
  await page.goto(origin+'/'+query,{waitUntil:'domcontentloaded'})
  const record=async(name,settle=true)=>{
   if(settle)await page.waitForFunction(()=>bench.ready,null,{timeout:70000})
   const phase=await page.evaluate(()=>bench.read())
   phase.net=await totals()
   result.phases[name]=phase
   console.log(label,index,name,settle?Math.round(phase.settled)+' ms':phase.draws+' draws',(phase.net.bytes/1e6).toFixed(2),'MB',phase.selected,'tiles',phase.buildings,'parts',phase.failed,'failed')
   if(phase.glError||phase.lost||result.errors||result.unexpected)throw Error('Scene or network error')
   if(settle)await page.screenshot({path:file+'-'+name+'.png'})
   return phase
  }
  const entry=await record('entry')
  if(!entry.descent||!entry.aircraft||!entry.painted||!entry.credits||!entry.selected||
   (globe&&(!entry.globe||entry.radius!==1))||entry.buffer.join()!==(resolution==='4k'?'3840,2160':'1920,1080')||
   /swiftshader|llvmpipe|software rasterizer/i.test(entry.renderer))throw Error('Invalid initial view')
  if(profile)result.profileTimes=await trace(page,entry,file)
  if(trial){
   const worker=page.workers().find(w=>w.url().includes('earth-worker'))
   const stats=result.mesh=await worker.evaluate(()=>self.meshTrial)
   if(!stats?.bytes||stats.errors||stats.parts<entry.buildings||trial==='verify'&&stats.verified!==stats.cells){
    throw Error('The Wasm trial did not produce matching geometry')
   }
  }
  if(!args.includes('--entry')){
   await page.keyboard.press('t')
   await page.waitForFunction(()=>airQA.world.activity?.main.size)
   // Playwright can receive the click acknowledgement well after the
   // camera starts moving. Reset in the page, before the viewer handles it.
   for(const [name,phase] of [['turn','away'],['return','back']]){
    await page.evaluate(()=>document.getElementById('tileTest').addEventListener('click',bench.reset,{once:true,capture:true}))
    await page.locator('#tileTest').click()
    const r=await record(name)
    if(r.reuse?.phase!==phase)throw Error('Turn failed')
   }
   await page.keyboard.press('t')
   await page.waitForFunction(()=>airQA.world.scene.requestRenderMode)
   await page.evaluate(()=>bench.reset())
   await page.waitForTimeout(4000)
   await record('idle',false)
   await page.evaluate(()=>document.getElementById('pause').addEventListener('click',bench.reset,{once:true,capture:true}))
   await page.locator('#pause').click()
   await page.waitForFunction(()=>!airQA.active.paused)
   await page.waitForFunction(()=>performance.now()-bench.started>=8000)
   const play=await record('play',false)
   play.mbPerMinute=(play.net.bytes-result.phases.idle.net.bytes)*.06/(play.end-play.start)
  }
  if(trial&&!args.includes('--entry')){
   const worker=page.workers().find(w=>w.url().includes('earth-worker'))
   result.finalMesh=await worker.evaluate(()=>self.meshTrial)
  }
  result.complete=true
 }finally{
  clearTimeout(timer)
  result.end=sample()
  writeFileSync(file+'.json',JSON.stringify(result,null,2))
  await browser.close()
 }
}
let server
try{
 server=await prepare()
 const origin='http://'+host+':'+server.httpServer.address().port
 for(let i=1;i<=repeat;i++){
  if(stopAt-Date.now()<40000)throw Error('Insufficient time for another run')
  await run(origin,i)
 }
}finally{
 await server?.close()
 rmSync(outDir,{recursive:true,force:true})
}
