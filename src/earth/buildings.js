import {ShapeUtils,Vector2,Vector3} from 'three'
import {classifyRings,VectorTile} from '@mapbox/vector-tile'
import {PbfReader} from 'pbf'
import {PMTiles} from 'pmtiles'
import {replacesTower} from './crossings.js'
import {ecef,unproject,rad} from './geodesy.js'
import {buildingShape,facade,fitRoof} from './architecture.js'
export {buildingShape} from './architecture.js'

const host='https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com'
const fallback='2026-12-16.0'

export function buildingSource(url,read=fetch,transfer=()=>{}){
 return {
  getKey:()=>url,
  async getBytes(offset,length,signal){
   if(length>12*1024*1024)throw Error('Building tile too large')
   const range='bytes='+offset+'-'+(offset+length-1)
   const timeout=AbortSignal.timeout(12000)
   // Chromium can queue disjoint ranges behind one HTTP cache entry.
   // PMTiles still shares the index and the surface keeps resident cells.
   const r=await read(url,{cache:'no-store',headers:{range},signal:signal?AbortSignal.any([signal,timeout]):timeout})
   if(r.status!==206){await r.body?.cancel();throw Error('Expected a building tile range')}
   const data=await r.arrayBuffer()
   if(data.byteLength!==length)throw Error('Incomplete building tile')
   transfer(length)
   return {data,etag:r.headers.get('etag')||undefined}
  }
 }
}

async function release(){
 const r=await fetch(host+'/?list-type=2&delimiter=%2F&prefix=tiles%2F&max-keys=40',{signal:AbortSignal.timeout(5000)})
 if(!r.ok)return fallback
 const versions=[...(await r.text()).matchAll(/<Prefix>tiles\/(\d{4}-\d\d-\d\d\.\d+)\/<\/Prefix>/g)]
 return versions.map(match=>match[1]).sort().at(-1)||fallback
}

// Use a single release per worker. Only the visible z14 tiles carry both
// the footprints and the full height and building-part attributes.
let archive
export async function footprints({x,y,z},signal,transfer){
 archive??=release().catch(()=>fallback).then(version=>new PMTiles(
  buildingSource(host+'/tiles/'+version+'/buildings.pmtiles',fetch,transfer)))
 const pm=await archive
 signal.throwIfAborted()
 const tile=await pm.getZxy(z,x,y,signal)
 if(!tile)return {}
 return new VectorTile(new PbfReader(new Uint8Array(tile.data))).layers
}

// One foundation for adjoining parts. Start with the part that has a
// floor count so sloped glass and vertical panes can meet at a storey.
function groupedParts(layer){
 const primary=[],rest=[]
 for(let i=0;i<layer.length;i++){
  const f=layer.feature(i)
  if(f.properties.num_floors>0)primary.push(f)
  else rest.push(f)
 }
 return primary.concat(rest)
}

export function extrude(tile,layers,height,mesh){
 mesh?.reset()
 const {x,y,z,width}=tile
 const mid=unproject({x:x+.5,y:y+.5,z})
 const center=ecef(mid.lat,mid.lon)
 const positions=[],uv=[],wall=[],color=[],indices=[]
 const p=new Vector3()
 let count=0,estimated=0,roofs=0,inferredRoofs=0,style=0,reflective=false
 // Project a ring vertex once. Walls share the eave coordinates exactly.
 const project=(point,alt,drop=0)=>{
  const {lat,lon}=unproject({x:x+point.x,y:y+point.y,z})
  ecef(lat,lon,alt,p).sub(center)
  point.eave=p.clone()
  if(drop){
   const cos=Math.cos(lat*rad)
   point.base=p.clone().sub(new Vector3(cos*Math.cos(lon*rad),cos*Math.sin(lon*rad),Math.sin(lat*rad)).multiplyScalar(drop))
  }
 }
 const emit=(point,edge,rise,paint,xyz=point.eave)=>{
  positions.push(xyz.x,xyz.y,xyz.z)
  uv.push(point.x,point.y)
  wall.push(edge,rise)
  color.push(...paint,style)
 }
 const parts=new Set(),assemblies=new Map()
 for(const name of ['building_part','building']){
  const layer=layers[name]
  if(!layer)continue
  const ordered=name==='building_part'?groupedParts(layer):null
  for(let i=0;i<layer.length;i++){
   const f=ordered?ordered[i]:layer.feature(i),props=f.properties
   if(f.type!==3||parts.has(props.id))continue
   const shape=buildingShape(props)
   if(!shape)continue
   for(const rings of classifyRings(f.loadGeometry())){
    const [outer,...holes]=rings.map(r=>r.map(v=>new Vector2(v.x/f.extent,v.y/f.extent)))
    if(outer.length<4)continue
    const triangles=ShapeUtils.triangulateShape(outer,holes)
    if(!triangles.length)continue
    if(props.building_id)parts.add(props.building_id)
    const centroid=outer.reduce((sum,v)=>sum.add(v),new Vector2()).multiplyScalar(1/outer.length)
    if(props.class==='bridge_structure'&&replacesTower(props,unproject({x:x+centroid.x,y:y+centroid.y,z})))continue
    const area=Math.abs(ShapeUtils.area(outer))*width**2
    const profile=facade(props,area,shape,props.building_id??props.id??i)
    const {color:front,roof}=profile
    style=profile.style
    if(shape.top>35&&(profile.finish==='glass'||profile.finish==='tower'))reflective=true
    const pitched=!holes.length&&fitRoof(props,shape,outer,width,area)
    count++
    if(shape.estimated)estimated++
    let ground=height(centroid.x,centroid.y)
    if(props.building_id&&shape.top>=30){
     const group=assemblies.get(props.building_id)
     if(!group)assemblies.set(props.building_id,{ground,centroid,shape,floor:profile.floor})
     else if(centroid.distanceTo(group.centroid)*width<80){
      ground=group.ground
      if(!props.num_floors&&group.shape.bottom===shape.bottom&&group.shape.top===shape.top)profile.floor=group.floor
     }
    }
    const top=ground+shape.top,eave=top-(pitched?.rise||0)
    const bottom=ground+(shape.bottom>0?shape.bottom:-4)
    const start=positions.length/3,paths=[outer,...holes]
    // The bias reserves negative wall coordinates for roofs. A buried
    // seam cannot add a storey or raise a loading door.
    const floorScale=3.2/profile.floor
    const upper=8+(eave-ground-shape.bottom)*floorScale
    const lower=8+Math.max(-7,(bottom-ground-shape.bottom)*floorScale)
    if(pitched){
     roofs++
     if(pitched.inferred)inferredRoofs++
    }
    if(mesh){
     mesh.add(paths,triangles,pitched,area,eave,bottom,upper,lower,floorScale,top,front,roof,style)
     continue
    }
    for(const path of paths)for(let i=0;i<path.length;i++){
     const v=path[i],rise=pitched?.heights?.[i]??0
     project(v,eave+rise,eave+rise-bottom)
     v.level=upper+rise*floorScale
    }
    // XYZ y increases south, so reverse planar roof winding.
    const face=(a,b,c)=>indices.push(start+a,start+c,start+b)
    if(pitched?.heights){
     for(let i=0;i<outer.length;i++){
      const v=outer[i]
      if(pitched.glass)emit(v,pitched.edge[i],v.level,front)
      else emit(v,0,-1,roof)
     }
     for(const [a,b,c] of triangles)face(a,b,c)
    }else if(pitched?.apex){
     project(pitched.apex,top)
     const steep=pitched.rise>Math.sqrt(area)
     for(const v of [...outer,pitched.apex])emit(v,0,steep?-2:-1,steep?front:roof)
     for(let i=0;i<outer.length;i++)face(i,(i+1)%outer.length,outer.length)
    }else if(pitched){
     project(pitched.start,top)
     project(pitched.end,top)
     for(const v of [...pitched.outline,pitched.start,pitched.end])emit(v,0,-1,roof)
     face(0,1,5);face(2,3,4)
     if(!pitched.peak){face(0,5,4);face(2,4,5)}
     if(pitched.gable){
      const [a,b,c,d]=pitched.outline
      for(const v of [b,c,pitched.end,d,a,pitched.start])emit(v,0,-2,front)
      face(6,7,8);face(9,10,11)
     }else{face(1,2,5);face(3,0,4)}
    }else{
     for(const path of paths)for(const vertex of path)emit(vertex,0,-1,roof)
     for(const [a,b,c] of triangles)face(a,b,c)
    }
    for(const path of paths)for(let k=0;k<path.length;k++){
     const a=path[k],b=path[(k+1)%path.length]
     const first=positions.length/3
     const distance=a.distanceTo(b)*width
     emit(a,0,a.level,front)
     emit(b,distance,b.level,front)
     emit(a,0,lower,front,a.base)
     emit(b,distance,lower,front,b.base)
     indices.push(first,first+1,first+2,first+2,first+1,first+3)
    }
   }
  }
 }
 if(mesh)return {center,count,estimated,roofs,inferredRoofs,reflective,...mesh.finish(tile,center)}
 return {center,count,estimated,roofs,inferredRoofs,reflective,positions:new Float32Array(positions),uv:new Float32Array(uv),
  wall:new Float32Array(wall),color:new Uint8Array(color),indices:new Uint32Array(indices)}
}
