import {FlightWorld as OpenFlight} from '../open/world.js'
import {OpenSurface} from '../earth/open.js'
import {instantiateCore} from './core.js'
import {createBackend,pipelines,ViewPass} from './draw.js'
import {Transfers} from './transfers.js'

const uploadBudget=4*1024*1024

async function acquire(){
 if(!navigator.gpu)throw Error('WebGPU is unavailable')
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
 if(!adapter||adapter.info?.isFallbackAdapter)throw Error('No hardware WebGPU adapter')
 const requiredFeatures=window.airQA&&adapter.features.has('timestamp-query')?['timestamp-query']:[]
 const device=await adapter.requestDevice({requiredFeatures})
 try{
  const format=navigator.gpu.getPreferredCanvasFormat()
  const start=performance.now()
  const module=fetch('/scenery-engine.wasm').then(async response=>{
   if(!response.ok)throw Error('Missing experimental module')
   const bytes=await response.arrayBuffer()
   const read=performance.now()
   const core=await instantiateCore(bytes)
   return {core,bytes:bytes.byteLength,read:read-start,compile:performance.now()-read}
  })
  const shaderStart=performance.now()
  const program=pipelines(device,format).then(p=>({p,ms:performance.now()-shaderStart}))
  const [{p,ms},{core,bytes,read,compile}]=await Promise.all([program,module])
  const backend=createBackend(device,format,p,core)
  Object.assign(backend.stats,{wasmBytes:bytes,wasmRead:read,wasmCompile:compile,shaderStart,
   shaderSetup:ms,shaderReady:shaderStart+ms})
  return backend
 }catch(error){device.destroy();throw error}
}

class Surface extends OpenSurface{
 constructor(service,options,backend){
  super(service,options)
  this.coverage=backend.core.coverage
  this.transfers=new Transfers(backend.core)
  this.priority=new WeakMap()
  this.stats=backend.stats
  for(const store of [this.land,this.city]){
   const load=store.load
   store.load=async(tile,signal)=>{
    const item=await load(tile,signal)
    if(signal.aborted)return item
    return backend.resources.prepare(item,this.transfers,this.priority.get(tile)??4,signal)
   }
  }
 }
 plan(...args){
  const plan=super.plan(...args)
  // The north-up camera can borrow every main-view resource. Keep its
  // smaller queue behind the nearest visible layer of the main camera.
  const inset=args[4]>0
  if(!inset)this.priority=new WeakMap()
  const queues=[plan.first,plan.detail,plan.buildings]
  for(const [index,tiles] of queues.entries()){
   for(const tile of tiles)if(!this.priority.has(tile))this.priority.set(tile,(inset?2:0)+index)
  }
  return plan
 }
 flush(){
  const n=this.transfers.flush(uploadBudget)
  if(!n)return
  this.stats.uploadFrames++
  this.stats.maxTransfer=Math.max(n,this.stats.maxTransfer)
 }
 dispose(){
  this.transfers.dispose()
  super.dispose()
 }
 render(renderer,view,inset,sun){
  const scene=this.scene
  scene.clear()
  for(const tile of inset?this.globe:this.selection){
   if(tile.tree)continue
   const item=tile.base?this.city.get(tile):this.land.get(tile)
   if(!item?.mesh)continue
   if(tile.base)scene.add(item.mesh)
   else this.partial.draw(scene,tile,item,inset)
  }
  renderer.record(scene,view,sun)
 }
}

class GroundRenderer{
 constructor(backend,renderer,atmo){
  Object.assign(this,backend)
  this.gpu=true
  this.draws=0
  this.atmo=atmo
  this.canvas=renderer.domElement
  this.target=document.createElement('canvas')
  Object.assign(this.target.style,{width:'100%',height:'100%'})
  this.context=this.target.getContext('webgpu')
  this.context.configure({device:this.device,format:this.format,alphaMode:'opaque'})
  this.main=new ViewPass(backend)
  document.getElementById('earth').appendChild(this.target)
 }
 get drawingBufferWidth(){return this.target.width}
 get drawingBufferHeight(){return this.target.height}
 resize(samples){
  const {width,height}=this.canvas
  if(!width||!height)return
  if(this.target.width!==width)this.target.width=width
  if(this.target.height!==height)this.target.height=height
  this.msaaSamples=samples
  this.main.resize(width,height,samples)
 }
 record(scene,view,sun){
  const encoder=this.device.createCommandEncoder()
  this.main.record(encoder,this.context.getCurrentTexture().createView(),scene,view,sun)
  this.device.queue.submit([encoder.finish()])
  this.timer?.submitted(encoder)
 }
 draw(surface,view){
  if(!view)return
  surface.render(this,view,false,this.atmo.light)
  this.draws++
 }
 release(){
  this.resources.release()
  this.main.releaseTargets()
 }
 dispose(){
  this.release()
  this.main.dispose()
  this.timer?.dispose()
  this.context.unconfigure()
  this.target.remove()
  this.device.destroy()
 }
}

export class FlightWorld extends OpenFlight{
 constructor(...args){
  super(...args)
  this.engine='webgpu'
 }
 async init(){
  if(this.scene)return
  this.backend=await acquire()
  if(this.disposed){this.backend.device.destroy();return}
  return super.init()
 }
 createRenderer(renderer){return new GroundRenderer(this.backend,renderer,this.atmo)}
 createSurface(options){return new Surface(this.service,options,this.backend)}
 draw(...args){
  if(this.ready&&!this.lost&&!document.hidden)this.surface?.flush()
  super.draw(...args)
 }
}
