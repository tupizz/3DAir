import {filterShader} from './shaders.js'

const align=n=>Math.ceil(n/4)*4
function slopes(array){
 // Vertex buffer strides are a multiple of four bytes.
 const out=new Int8Array(array.length*2)
 for(let i=0;i<array.length;i+=2){
  out[2*i]=array[i];out[2*i+1]=array[i+1]
 }
 return out
}

export class Resources{
 constructor(device,stats){
  this.device=device
  this.stats=stats
  this.cache=new Map()
  const module=device.createShaderModule({code:filterShader,label:'Imagery downsampling'})
  this.filter=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'screen'},
   fragment:{module,entryPoint:'downsample',targets:[{format:'rgba8unorm'}]}})
  this.linear=device.createSampler({magFilter:'linear',minFilter:'linear'})
 }
 own(source,record){
  const drop=()=>{
   this.cache.delete(source)
   source.removeEventListener('dispose',drop)
   record.release()
   this.stats.residentBytes-=record.bytes
  }
  source.addEventListener('dispose',drop)
  record.drop=drop
  this.cache.set(source,record)
  this.stats.residentBytes+=record.bytes
  this.stats.peakBytes=Math.max(this.stats.peakBytes,this.stats.residentBytes)
  return record
 }
 geometry(g){
  if(this.cache.has(g))return this.cache.get(g)
  const {position,uv,slope,wall,paint}=g.attributes
  const attributes=wall?[position.array,uv.array,wall.array,paint.array]:[position.array,uv.array,slopes(slope.array)]
  let bytes=0
  const upload=(data,usage)=>{
   const size=align(data.byteLength)
   const buffer=this.device.createBuffer({size,usage:usage|GPUBufferUsage.COPY_DST})
   const source=size===data.byteLength?data:new Uint8Array(size)
   if(source!==data)source.set(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
   this.device.queue.writeBuffer(buffer,0,source)
   bytes+=size
   this.stats.buffers++
   this.stats.uploaded+=size
   return buffer
  }
  const vertices=attributes.map(a=>upload(a,GPUBufferUsage.VERTEX))
  const index=upload(g.index.array,GPUBufferUsage.INDEX)
  const type=g.index.array.BYTES_PER_ELEMENT===4?'uint32':'uint16'
  return this.own(g,{bytes,vertices,index,type,count:g.index.count,
   release(){for(const v of vertices)v.destroy();index.destroy()}})
 }
 mipmaps(encoder,texture){
  const device=this.device
  let from=texture.createView({baseMipLevel:0,mipLevelCount:1})
  for(let i=1;i<texture.mipLevelCount;i++){
   const to=texture.createView({baseMipLevel:i,mipLevelCount:1})
   const group=device.createBindGroup({layout:this.filter.getBindGroupLayout(0),entries:[
    {binding:0,resource:this.linear},{binding:1,resource:from}
   ]})
   const pass=encoder.beginRenderPass({colorAttachments:[{view:to,loadOp:'clear',storeOp:'store'}]})
   pass.setPipeline(this.filter)
   pass.setBindGroup(0,group)
   pass.draw(3)
   pass.end()
   from=to
   this.stats.mipmapDraws++
  }
 }
 imagery(source,encoder){
  if(this.cache.has(source))return this.cache.get(source)
  const {width,height}=source.image
  const mipLevelCount=1+Math.floor(Math.log2(Math.max(width,height)))
  const size=[width,height]
  const texture=this.device.createTexture({size,mipLevelCount,format:'rgba8unorm',
   usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT})
  this.device.queue.copyExternalImageToTexture({source:source.image},{texture},size)
  this.stats.textures++
  this.stats.uploaded+=width*height*4
  this.mipmaps(encoder,texture)
  const bytes=Math.ceil(width*height*16/3)
  return this.own(source,{bytes,texture,view:texture.createView(),release:()=>texture.destroy()})
 }
 release(){
  for(const record of this.cache.values())record.drop()
 }
}
