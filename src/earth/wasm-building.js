// SPDX-License-Identifier: GPL-3.0-only
// Experimental worker backend. Projection, generation of walls and roofs,
// indexing and attribute packing happen once per cell in building-mesh.rs.
// Keep vector decoding, triangulation, material and roof selection shared.
const rgba=([r,g,b],style)=>(r|g<<8|b<<16|style<<24)>>>0

function roofKind(fit,area){
 if(!fit)return 0
 if(fit.heights)return fit.glass?2:1
 if(fit.apex)return fit.rise>Math.sqrt(area)?4:3
 return fit.gable?5:fit.peak?6:7
}

export class BuildingMesh{
 constructor(wasm,stats){
  this.stats=stats
  this.wasm=wasm
  this.data=new Float64Array(16384)
  this.reset()
 }
 reset(){this.used=0}
 add(paths,triangles,fit,area,eave,bottom,upper,lower,floorScale,top,front,roof,style){
  const kind=roofKind(fit,area)
  const slope=kind===1||kind===2
  const faces=kind<=2?triangles.length:0
  let n=this.used
  let length=n+16+3*faces
  for(const path of paths)length+=1+path.length*(slope?4:2)
  if(length>this.data.length){
   const data=new Float64Array(Math.max(length,this.data.length*2))
   data.set(this.data)
   this.data=data
  }
  const d=this.data
  d[n++]=kind
  d[n++]=paths.length
  d[n++]=faces
  d[n++]=eave
  d[n++]=bottom
  d[n++]=upper
  d[n++]=lower
  d[n++]=floorScale
  d[n++]=top
  d[n++]=rgba(front,style)
  d[n++]=rgba(roof,style)
  for(const path of paths){
   d[n++]=path.length
   for(let i=0;i<path.length;i++){
    const v=path[i]
    d[n++]=v.x
    d[n++]=v.y
    if(slope){
     d[n++]=fit.heights[i]
     d[n++]=fit.edge[i]
    }
   }
  }
  if(kind<=2){
   for(const [a,b,c] of triangles){
    d[n++]=a
    d[n++]=b
    d[n++]=c
   }
  }else if(fit.apex){
   d[n++]=fit.apex.x
   d[n++]=fit.apex.y
  }else{
   d[n++]=fit.outline[0]===paths[0][0]?0:1
   d[n++]=fit.start.x
   d[n++]=fit.start.y
   d[n++]=fit.end.x
   d[n++]=fit.end.y
  }
  this.used=n
 }
 finish({x,y,z,width},center){
  const w=this.wasm
  const start=performance.now()
  const offset=w.input(this.used)
  new Float64Array(w.memory.buffer,offset,this.used).set(this.data.subarray(0,this.used))
  const packed=performance.now()
  const size=w.extrude(x,y,2**-z,width,center.x,center.y,center.z)
  // A grow invalidates previous views. Copy final attributes into ordinary
  // ArrayBuffers for the same transferable message as the JS renderer.
  const built=performance.now()
  const buffer=w.memory.buffer
  const output={
   positions:new Float32Array(buffer,w.attribute(0),3*size).slice(),
   uv:new Float32Array(buffer,w.attribute(1),2*size).slice(),
   wall:new Float32Array(buffer,w.attribute(2),2*size).slice(),
   color:new Uint8Array(buffer,w.attribute(3),4*size).slice(),
   indices:new Uint32Array(buffer,w.attribute(4),w.attribute(5)).slice()
  }
  if(this.stats){
   const s=this.stats
   s.copyOut+=performance.now()-built
   s.copyIn+=packed-start
   s.kernel+=built-packed
   s.inputBytes+=8*this.used
   for(const field of Object.values(output))s.outputBytes+=field.byteLength
  }
  return output
 }
}
