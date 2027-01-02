import {Matrix4,Vector3} from 'three'
import {Resources} from './resources.js'
import {filterShader,surfaceShader} from './shaders.js'
import {PassTimes} from './timing.js'

const depthFormat='depth32float'
function vertex(format,arrayStride,shaderLocation){
 return {arrayStride,attributes:[{format,offset:0,shaderLocation}]}
}
const shared=[vertex('float32x3',12,0),vertex('float32x2',8,1)]
const layouts=[
 ['land','ground',[...shared,vertex('snorm8x4',4,2)]],
 ['building','city',[...shared,vertex('float32x2',8,2),vertex('unorm8x4',4,3)]]
]

export async function pipelines(device,format){
 const main=device.createBindGroupLayout({entries:[
  {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform'}},
  {binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{}}
 ]})
 const tile=device.createBindGroupLayout({entries:[
  {binding:0,visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT,buffer:{type:'uniform',hasDynamicOffset:true}},
  {binding:1,visibility:GPUShaderStage.FRAGMENT,texture:{}}
 ]})
 const layout=device.createPipelineLayout({bindGroupLayouts:[main,tile]})
 const module=device.createShaderModule({label:'Open ground and city',code:surfaceShader})
 const mip=device.createShaderModule({code:filterShader,label:'Imagery downsampling'})
 const variants={}
 const filter=device.createRenderPipelineAsync({layout:'auto',vertex:{module:mip,entryPoint:'screen'},
  fragment:{module:mip,entryPoint:'downsample',targets:[{format:'rgba8unorm'}]}})
 const [downsample]=await Promise.all([filter,...[1,4].map(async count=>{
  variants[count]=await Promise.all(layouts.map(([entryPoint,fragment,buffers])=>
   device.createRenderPipelineAsync({layout,label:fragment+' '+count,
    vertex:{module,entryPoint,buffers},fragment:{module,entryPoint:fragment,targets:[{format}]},
    primitive:{cullMode:'back'},multisample:{count},
    depthStencil:{format:depthFormat,depthCompare:'less-equal',depthWriteEnabled:true}
   })))
 })])
 const sampler=device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',maxAnisotropy:8})
 return {main,tile,variants,sampler,downsample}
}

// Keep matrices camera-relative until the last conversion to f32.
// Main and north-up views own their uniforms, but share tile buffers.
export class ViewPass{
 constructor(backend){
  Object.assign(this,backend)
  this.frameData=new Float32Array(36)
  this.matrix=new Matrix4()
  this.sun=new Vector3()
  this.frame=this.uniform(this.frameData.byteLength)
  this.frameGroup=this.device.createBindGroup({layout:this.programs.main,entries:[
   {binding:0,resource:{buffer:this.frame}},{binding:1,resource:this.programs.sampler}
  ]})
  this.stride=Math.ceil(80/this.device.limits.minUniformBufferOffsetAlignment)*this.device.limits.minUniformBufferOffsetAlignment
 }
 uniform(size){
  return this.device.createBuffer({size,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST})
 }
 resize(width,height,samples){
  if(this.width===width&&this.height===height&&this.samples===samples)return
  this.releaseTargets()
  Object.assign(this,{width,height,samples})
  const target=format=>this.device.createTexture({size:[width,height],format,sampleCount:samples,
   usage:GPUTextureUsage.RENDER_ATTACHMENT})
  this.depth=target(depthFormat)
  this.msaa=samples>1?target(this.format):null
 }
 prepare(count){
  if(this.objects&&this.capacity>=count)return
  this.objects?.destroy()
  this.capacity=Math.max(128,2*count)
  this.data=new Float32Array(this.capacity*this.stride/4)
  this.objects=this.uniform(this.data.byteLength)
  this.groups=new WeakMap()
 }
 record(encoder,destination,scene,view,light,name='ground'){
  const {device,stats,core,resources,programs,frameData}=this
  const {camera}=view
  camera.projectionMatrix.toArray(frameData)
  camera.matrixWorldInverse.toArray(frameData,16)
  this.sun.set(light.x,light.z,-light.y).transformDirection(camera.matrixWorldInverse).toArray(frameData,32)
  frameData[35]=Math.log2(1+camera.far)
  device.queue.writeBuffer(this.frame,0,frameData)
  this.prepare(scene.children.length)
  const items=[]
  scene.matrixWorldNeedsUpdate=true
  scene.updateMatrixWorld()
  for(const mesh of scene.children){
   const uniforms=mesh.material.uniforms
   const geo=resources.geometry(mesh.geometry)
   const map=resources.imagery(uniforms.ortho.value,encoder)
   if(!this.groups.has(map))this.groups.set(map,device.createBindGroup({layout:programs.tile,entries:[
    {binding:0,resource:{buffer:this.objects,size:80}},{binding:1,resource:map.view}
   ]}))
   const at=items.length*this.stride/4
   this.matrix.multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld).toArray(this.data,at)
   uniforms.crop.value.toArray(this.data,at+16)
   items.push({geo,pipeline:mesh.geometry.attributes.wall?1:0,count:geo.count,group:this.groups.get(map)})
  }
  const bytes=items.length*this.stride
  if(bytes)device.queue.writeBuffer(this.objects,0,this.data.buffer,0,bytes)
  stats.uniformBytes+=bytes+frameData.byteLength
  const viewColor=this.msaa?.createView()??destination
  const timestampWrites=this.timer?.begin(name)
  const pass=encoder.beginRenderPass({label:'Open terrain',timestampWrites,
   colorAttachments:[{view:viewColor,resolveTarget:this.msaa?destination:undefined,loadOp:'clear',
    clearValue:{r:.6,g:.76,b:.91,a:1},storeOp:this.msaa?'discard':'store'}],
   depthStencilAttachment:{view:this.depth.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'store'}
  })
  pass.setBindGroup(0,this.frameGroup)
  const choices=programs.variants[this.samples]
  core.draw(items,{
   pipeline:i=>pass.setPipeline(choices[i]),
   bind:i=>{
    const {geo,group}=items[i]
    pass.setBindGroup(1,group,[i*this.stride])
    for(let j=0;j<geo.vertices.length;j++)pass.setVertexBuffer(j,geo.vertices[j])
    pass.setIndexBuffer(geo.index,geo.type)
   },
   draw:(count,instances)=>{pass.drawIndexed(count,instances);stats.draws++}
  })
  pass.end()
  this.timer?.end(encoder,timestampWrites)
 }
 releaseTargets(){
  this.msaa?.destroy();this.depth?.destroy()
  this.width=this.height=0
 }
 dispose(){
  this.releaseTargets()
  this.objects?.destroy()
  this.frame.destroy()
 }
}

export function createBackend(device,format,programs,core){
 const stats={buffers:0,textures:0,uploaded:0,writes:0,patchBytes:0,uploadFrames:0,maxTransfer:0,
  uniformBytes:0,residentBytes:0,peakBytes:0,mipmapDraws:0,draws:0}
 const timer=device.features.has('timestamp-query')?new PassTimes(device,stats):null
 const resources=new Resources(device,stats,programs.downsample,timer)
 return {device,core,format,programs,resources,stats,timer}
}
