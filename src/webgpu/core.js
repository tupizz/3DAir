import {Frustum} from 'three'
import {describe} from '../earth/coverage.js'
import {imageryZoom} from '../earth/raster.js'
import {radius,terrainCeiling} from '../earth/geodesy.js'

// Each instance owns one quadtree. JS retains the tile identities used by
// residency and the worker. Rust keeps their immutable bounds by slot.
export async function instantiateCore(bytes){
 const tiles=new Map(),slots=[null],changed=new Set()
 const survey={
  get low(){return this.minimum},
  set low(value){this.minimum=value;if(this.slot)changed.add(this)},
  get high(){return this.maximum},
  set high(value){this.maximum=value;if(this.slot)changed.add(this)}
 }
 let current,commands,pass,buffer,words,values,transfers,copy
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
  tile(slot,parent,x,y,z,pointer){
   // A new cell or a growing result buffer can grow Wasm memory.
   memory()
   const t=describe(x,y,z,slots[parent])
   Object.setPrototypeOf(t,survey)
   t.slot=slot
   tiles.set(t.id,t)
   slots[slot]=t
   const i=pointer/8
   t.center.toArray(values,i)
   t.normal.toArray(values,i+3)
   t.east.toArray(values,i+6)
   t.north.toArray(values,i+9)
   values[i+12]=t.width
   // Municipal imagery can change level with pixel scale. In those
   // cells keep asking the shared policy, as for a custom zoom function.
   const limit=imageryZoom(t)
   values[i+13]=imageryZoom(t,1)===limit?limit:0
  },
  retire(slot){
   const t=slots[slot]
   if(t.resident||t.structure?.resident||t.stand?.resident)return 0
   tiles.delete(t.id)
   changed.delete(t)
   t.slot=0
   slots[slot]=null
   return 1
  },
  imagery_zoom:(slot,scale)=>current.maxZoom(slots[slot],scale),
  visible(pointer,count){
   memory()
   const {roots,leaves,branches}=current
   // Postorder records are two u32s followed by two f64s.
   for(let i=pointer/8,end=i+count*3;i<end;i+=3){
    const tile=slots[words[2*i]],children=words[2*i+1]
    const node={tile,range:values[i+1],pixels:values[i+2]}
    if(children){
     node.children=roots.splice(-children)
     if(tile.z>=6)branches.push(node)
    }else leaves.push(tile)
    roots.push(node)
   }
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
 if(!wasm.survey)throw Error('Rebuild the scenery module for this viewer')
 const coverage={tiles,select({view,height,ground,minZoom=6,maxZoom=()=>16,threshold=460,disk=0,rangeLimit=Infinity,buildings=false}){
  const plan={roots:[],branches:[],leaves:[],threshold}
  current={...plan,view,height,ground,maxZoom,rangeLimit,disk}
  try{
   for(const tile of changed)wasm.survey(tile.slot,tile.low??NaN,tile.high??NaN)
   changed.clear()
   wasm.select(minZoom,Number(buildings),Number(maxZoom===imageryZoom))
  }finally{current=null}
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
