import {meanSeaLevel} from 'egm96-universal'
import {project,unproject} from './geodesy.js'
import {HeightPool,readImage} from './raster.js'
import {loadCargo} from './cargo.js'
import {meshGrid,sampleTile,renderedHeight} from './topography.js'
import {canopies,landForTile,readCanopy} from './canopy.js'
import {footprints,extrude} from './buildings.js'
import {loadMesh,recordMesh} from './mesh-trial.js'

const backend=import.meta.env.MESH_TRIAL?loadMesh():null
const pool=new HeightPool()
const jobs=new Map()
async function sample({lat,lon},signal){
 if(Math.abs(lat)>85.051129)return
 const t=project(lat,lon,12)
 const raster=await pool.get(t,signal)
 return sampleTile(raster,t)(0,0)+meanSeaLevel(lat,lon)
}
async function build(kind,tile,signal){
 if(kind==='sample')return Promise.all(tile.map(p=>sample(p,signal).catch(()=>undefined)))
 if(kind==='buildings'||kind==='canopy'){
  const trees=kind==='canopy'
  const read=trees?readCanopy:footprints
  const data=await read(tile,signal,bytes=>self.postMessage({bytes}))
  if(!data||!trees&&!data.building&&!data.building_part)return {count:0}
  const height=sampleTile(await pool.get(tile,signal),tile)
  const {x,y,z}=tile
  const ground=(u,v)=>{
   const {lat,lon}=unproject({x:x+u,y:y+v,z})
   return height(u,v)+meanSeaLevel(lat,lon)
  }
  if(!trees){
   const mesh=backend?await backend:null
   signal.throwIfAborted()
   const result=extrude(tile,data,ground,mesh)
   if(mesh)recordMesh(mesh,result,tile,data,ground,import.meta.env.MESH_TRIAL==='verify')
   return result
  }
  const land=await landForTile(tile)
  signal.throwIfAborted()
  return canopies(tile,data,ground,land)
 }
 // Start both reads together. Even when a DEM is missing, close an
 // already decoded bitmap before falling back to the coarser parent.
 const terrain=pool.get(tile,signal).catch(()=>null)
 const image=await readImage(tile,signal)
 try{
  const raster=await terrain
  signal.throwIfAborted()
  if(!raster)throw Error('Height unavailable')
  const segments=tile.z<12?64:tile.z<14?96:tile.z<16?48:20
  const ground=meshGrid(tile,segments,sampleTile(raster,tile),meanSeaLevel)
  const cargo=await loadCargo(tile,image,(u,v)=>renderedHeight(ground,u,v)).catch(()=>null)
  signal.throwIfAborted()
  return {...image,...ground,cargo,coarseElevation:raster.z<Math.min(12,tile.z)}
 }catch(error){image.image.close();throw error}
}

self.onmessage=async ({data:{id,kind,tile,cancel}})=>{
 if(cancel){jobs.get(cancel)?.abort();return}
 const controller=new AbortController()
 jobs.set(id,controller)
 try{
  const result=await build(kind,tile,controller.signal)
  const buffers=Object.values(result).filter(ArrayBuffer.isView).map(a=>a.buffer)
  if(result.image)buffers.push(result.image)
  if(result.cargo)buffers.push(result.cargo.matrices.buffer,result.cargo.colors.buffer)
  self.postMessage({id,result},buffers)
 }catch{self.postMessage({id,error:true})}
 finally{jobs.delete(id)}
}
