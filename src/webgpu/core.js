import {Frustum} from 'three'
import {describe} from '../earth/coverage.js'
import {radius,terrainCeiling} from '../earth/geodesy.js'

// Only the active flight owns this module. The Rust traversal asks for
// survey bounds as it reaches a tile. Keep the original identities so
// both cameras, the worker and the residency tracker agree on reuse.
export async function instantiateCore(bytes){
 const tiles=new Map(),path=[]
 let frame=0,current,commands,pass,buffer,words,values,transfers,copy
 const memory=()=>{
  if(buffer===wasm.memory.buffer)return
  buffer=wasm.memory.buffer
  words=new Uint32Array(buffer)
  values=new Float64Array(buffer)
 }
 const scene={
  camera(pointer){
   memory()
   const {view,height,ground,threshold,rangeLimit,disk}=current
   const {eye,up,right,direction,aspect,fovy,clip}=view
   const tangent=Math.tan(fovy*.5)
   let i=pointer/8
   for(const axis of [eye,up,right,direction]){axis.toArray(values,i);i+=3}
   for(const plane of new Frustum().setFromProjectionMatrix(clip).planes){
    plane.normal.toArray(values,i)
    values[i+3]=plane.constant
    i+=4
   }
   values.set([aspect,tangent,height/(2*tangent),ground,disk,rangeLimit,threshold,radius,terrainCeiling],i)
  },
  tile(x,y,z,pointer){
   const id=z+'/'+x+'/'+y
   const parent=z?path[z-1]:null
   let t=tiles.get(id)
   if(!t)tiles.set(id,t=describe(x,y,z,parent))
   path[z]=t;t.parent=parent;t.used=frame
   let i=pointer/8
   t.center.toArray(values,i)
   t.normal.toArray(values,i+3)
   t.east.toArray(values,i+6)
   t.north.toArray(values,i+9)
   values[i+12]=t.width
   values[i+13]=t.low??NaN
   values[i+14]=t.high??NaN
  },
  imagery_zoom(z,scale){return current.maxZoom(path[z],scale)},
  visible(z,range,pixels,children){
   const tile=path[z],node={tile,range,pixels}
   if(children){
    node.children=current.roots.splice(-children)
    if(z>=6)current.branches.push(node)
   }else current.leaves.push(tile)
   current.roots.push(node)
  },
  meshes(pointer){
   memory()
   let i=pointer/4
   for(const {pipeline,count,instances=1} of commands){
    words[i++]=pipeline
    words[i++]=count
    words[i++]=instances
   }
  },
  jobs(pointer){
   memory()
   let i=pointer/4
   for(const {size,priority,alignment=4} of transfers){
    words[i++]=size
    words[i++]=priority
    words[i++]=alignment
   }
  },
  write:(id,n)=>copy(id,n),
  pipeline:id=>pass.pipeline(id),
  bind:id=>pass.bind(id),
  draw_indexed:(count,instances)=>pass.draw(count,instances)
 }
 const {instance}=await WebAssembly.instantiate(bytes,{scene})
 const wasm=instance.exports
 const coverage={tiles,select({view,height,ground,minZoom=6,maxZoom=()=>16,threshold=460,disk=0,rangeLimit=Infinity,buildings=false}){
  const plan={roots:[],branches:[],leaves:[],threshold}
  current={...plan,view,height,ground,maxZoom,rangeLimit,disk}
  frame++
  try{wasm.select(minZoom,Number(buildings))}
  finally{path.length=0;current=null}
  if(frame%90===0)for(const [id,t] of tiles){
   if(frame-t.used>180&&!t.resident&&!t.structure?.resident&&!t.stand?.resident)tiles.delete(id)
  }
  return plan
 }}
 return {coverage,upload(items,budget,write){
  if(!items.length||budget<4)return
  transfers=items;copy=write
  try{wasm.upload(items.length,budget)}finally{transfers=copy=null}
 },draw(items,encoder){
  if(!items.length)return
  commands=items;pass=encoder
  let pipelines=0
  for(const item of items)pipelines=Math.max(pipelines,item.pipeline+1)
  try{wasm.draw(items.length,pipelines)}finally{commands=pass=null}
 }}
}
