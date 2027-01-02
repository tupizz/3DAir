import {FlightWorld as OpenFlight} from '../open/world.js'
import {OpenSurface} from '../earth/open.js'
import {instantiateCore} from './core.js'
import {createBackend,pipelines,ViewPass} from './draw.js'

async function acquire(){
 if(!navigator.gpu)throw Error('WebGPU is unavailable')
 const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
 if(!adapter||adapter.info?.isFallbackAdapter)throw Error('No hardware WebGPU adapter')
 const device=await adapter.requestDevice()
 try{
  const format=navigator.gpu.getPreferredCanvasFormat()
  const start=performance.now()
  const program=pipelines(device,format).then(p=>({p,ms:performance.now()-start}))
  const module=fetch('/scenery-engine.wasm').then(async response=>{
   if(!response.ok)throw Error('Missing experimental module')
   const bytes=await response.arrayBuffer()
   const read=performance.now()
   const core=await instantiateCore(bytes)
   return {core,bytes:bytes.byteLength,read:read-start,compile:performance.now()-read}
  })
  const [{p,ms},{core,bytes,read,compile}]=await Promise.all([program,module])
  const backend=createBackend(device,format,p,core)
  Object.assign(backend.stats,{wasmBytes:bytes,wasmRead:read,wasmCompile:compile,shaderSetup:ms})
  return backend
 }catch(error){device.destroy();throw error}
}

class Surface extends OpenSurface{
 constructor(service,options,backend){
  super(service,options)
  this.coverage=backend.core.coverage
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
}
