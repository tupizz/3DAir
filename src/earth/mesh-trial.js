// Only the comparison command enables this module. Fail the trial if
// the requested backend or any of the reference attributes are missing.
import {BuildingMesh} from './wasm-building.js'
import {extrude} from './buildings.js'

export async function loadMesh(){
 const start=performance.now()
 const stats=self.meshTrial={cells:0,parts:0,verified:0,vertices:0,maxError:0,errors:0}
 const response=await fetch('/building-mesh.wasm')
 if(!response.ok)throw Error('Missing trial binary')
 const bytes=await response.arrayBuffer()
 const loaded=performance.now()
 const {instance}=await WebAssembly.instantiate(bytes)
 const ready=performance.now()
 Object.assign(stats,{bytes:bytes.byteLength,download:loaded-start,compile:ready-loaded,setup:ready-start})
 Object.assign(stats,{copyIn:0,copyOut:0,kernel:0,inputBytes:0,outputBytes:0})
 return new BuildingMesh(instance.exports,stats)
}

export function recordMesh(mesh,actual,tile,layers,ground,verify){
 const stats=self.meshTrial
 stats.cells++
 stats.parts+=actual.count
 stats.vertices+=actual.positions.length/3
 stats.capacity=mesh.wasm.memory.buffer.byteLength+mesh.data.byteLength
 if(!verify)return
 const expected=extrude(tile,layers,ground)
 for(const key of ['count','estimated','roofs','inferredRoofs','reflective']){
  if(actual[key]!==expected[key])stats.errors++
 }
 for(const key of ['indices','wall','color','uv','positions']){
  const a=actual[key],b=expected[key]
  if(a.length!==b.length){stats.errors++;continue}
  for(let i=0;i<a.length;i++){
   if(a[i]===b[i])continue
   const difference=Math.abs(a[i]-b[i])
   if(key==='positions'&&difference<=.00025)stats.maxError=Math.max(stats.maxError,difference)
   else stats.errors++
  }
 }
 stats.verified++
}
