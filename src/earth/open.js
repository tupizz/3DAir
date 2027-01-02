import {Scene,Vector3} from 'three'
import {project} from './geodesy.js'
import {renderedHeight} from './topography.js'
import {Coverage,resolveCoverage} from './coverage.js'
import {GroundPatches} from './patches.js'
import {imageryZoom} from './raster.js'
import {TileStore} from './tile-store.js'
import {Freight} from './instances.js'
import {Forest} from './forest.js'
import {Skyline} from './skyline.js'
import {CityShadows} from './city-shadows.js'
import {Bridges} from './bridges.js'
import {GroundLayouts,makeTile} from './material.js'
import {RoofAtlas,prepareRoofs} from './roof.js'

// Load one continuous layer before the final detail. Never request every
// intermediate level or neighbours outside the camera's selection.
function prioritize(plan,store,coverage=.48){
 const first=[],detail=[],fallback=new Set()
 function walk(node,base,ready=false){
  const {tile,children,pixels}=node
  if(!children){
   detail.push(node)
   // The other camera may already have a coarser parent. With the
   // globe closed the flight lens still needs its own way out of a gap.
   const from=base??tile
   if(!ready&&store.failed.has(from)&&!store.get(tile)){
    for(let parent=from.parent;parent&&parent.z>=Math.max(5,from.z-2);parent=parent.parent){
     if(store.failed.has(parent))continue
     if(!fallback.has(parent)){
      fallback.add(parent)
      first.push({tile:parent,range:node.range})
     }
     break
    }
   }
   return
  }
  ready=ready||!!store.get(tile)
  if(!base&&tile.z>=6&&(pixels<=plan.threshold*2/coverage||tile.z>=12)){
   if(!store.get(tile))first.push(node)
   base=tile
  }
  for(const child of children)walk(child,base,ready)
 }
 for(const root of plan.roots)walk(root)
 const order=nodes=>nodes.sort((a,b)=>a.range-b.range).map(n=>n.tile)
 return {first:order(first),detail:order(detail)}
}

const empty={roots:[],leaves:[]}
const vector=new Vector3()
function nearby(plan,view){
 if(!view)return []
 return plan.leaves.sort((a,b)=>a.center.distanceToSquared(view.eye)-b.center.distanceToSquared(view.eye))
  .slice(0,32).map(tile=>tile.structure??={base:tile,boundingSphere:tile.boundingSphere})
}
function roofSource(tile){
 let source=tile
 while(source.z>imageryZoom(tile))source=source.parent
 return source
}

function residentRaster(store,base){
 let tile=roofSource(base)
 while(tile&&!store.get(tile))tile=tile.parent
 return tile
}

export class OpenSurface{
 constructor(service,{loaded,unloaded,limit=12}={}){
  this.roofs=new RoofAtlas()
  this.bridges=new Bridges()
  this.shadows=new CityShadows()
  this.skyline=new Skyline()
  this.forest=new Forest()
  this.freight=new Freight()
  this.scene=new Scene()
  this.scene.matrixAutoUpdate=false
  this.service=service
  this.coverage=new Coverage()
  this.layouts=new GroundLayouts()
  this.partial=new GroundPatches()
  this.selection=[]
  this.globe=[]
  this.sources=new Set()
  this.version=0
  this.kind='terrain'
  const makeStore=(kind,limit)=>new TileStore({
   limit,
   load:async (record,signal)=>{
    const {x,y,z,lat,lon,width}=record.base??record
    const data=await service.request(kind,{x,y,z,lat,lon,width},signal)
    return kind==='canopy'?this.forest.make(data):makeTile(data,kind==='buildings',this.freight,this.layouts)
   },
   onLoad:(tile,item)=>{
    if(kind==='ground'){
     tile.low=item.low;tile.high=item.high
    }
    tile.resident=true
    this.version++
    if(item.mesh)loaded?.(tile)
   },
   onUnload:tile=>{
    tile.resident=false
    tile.firstVisible=undefined
    this.version++
    unloaded?.(tile)
   }
  })
  this.land=makeStore('ground',limit)
  this.city=makeStore('buildings',3)
  this.trees=makeStore('canopy',2)
 }
 sample({lat,lon}){
  let best=-1,result
  for(const layer of [this.selection,this.globe])for(const tile of layer){
   if(tile.base)continue
   const {x,y}=project(lat,lon,tile.z)
   const u=x-tile.x,v=y-tile.y
   if(u>=0&&u<=1&&v>=0&&v<=1&&tile.z>best){
    best=tile.z
    result=renderedHeight(this.land.get(tile),u,v)
   }
  }
  return result
 }
 get processing(){return Number(!!this.roofs.pending)+Number(!!this.shadows.pending)+Number(!!this.skyline.pending)}
 get queued(){return this.land.queue.length+this.city.queue.length+this.trees.queue.length}
 get pending(){return this.land.pending+this.city.pending+this.trees.pending+this.processing}
 get failed(){return this.land.failed.size+this.city.failed.size+this.trees.failed.size}
 get retryAt(){return Math.min(this.land.retryAt,this.city.retryAt,this.trees.retryAt)}
 get memoryBytes(){return Math.round(this.layouts.bytes+this.partial.bytes+this.land.bytes+this.city.bytes+this.trees.bytes+this.roofs.bytes+this.bridges.bytes+this.shadows.bytes+this.skyline.bytes)}
 get received(){return this.service.received}
 get settled(){return !this.pending&&(this.covered||this.held)}
 plan(view,height,ground,agl,disk,threshold){
  if(!view)return {terrain:empty,buildings:[],trees:[],first:[],detail:[]}
  const options={view,height,ground,disk}
  const terrain=this.coverage.select({...options,threshold,maxZoom:imageryZoom})
  const city=agl<5200&&height>0?this.coverage.select({...options,
   minZoom:14,maxZoom:()=>14,rangeLimit:Math.max(4200,Math.min(8000,agl*3+3600)),buildings:true}):empty
  const buildings=nearby(city,view)
  // Request canopy only where a typical crown still spans several pixels.
  // The small overhead camera uses its own pixel scale and radius.
  const range=Math.min(3800,height*12/(5*Math.tan(view.fovy*.5)))
  const trees=agl>2500?[]:buildings.filter(({base})=>
   view.eye.distanceTo(base.center)-base.boundingSphere.radius<range)
   .slice(0,disk?5:10).map(({base})=>base.stand??={base,tree:true,boundingSphere:base.boundingSphere})
  return {terrain,buildings,trees,...prioritize(terrain,this.land,this.quality?.coverage)}
 }
 update({frame,view,inset,height,ground,agl,radius,budget,progress,now,hold=false,scale=1,quality,detail,high=true}){
  this.height=height
  this.frame=frame
  this.held=hold
  this.budget=budget
  this.quality=quality
  const arrival=progress<.65
  const main=this.plan(view,height,ground,agl,0,arrival?940:460)
  const overhead=this.plan(inset,detail??896*scale,ground,agl,radius,320)
  const buildings=arrival?[]:[...new Set([...main.buildings,...overhead.buildings])]
  const trees=arrival?[]:[...new Set([...main.trees,...overhead.trees])]
  const roofs=buildings.map(t=>roofSource(t.base))
  const tiles=[...main.first,...main.detail,...overhead.first,...overhead.detail,...roofs]
  this.land.request(tiles,hold,now)
  this.city.request(buildings,hold,now)
  this.trees.request(trees,hold,now)
  const sources=this.sources
  sources.clear()
  this.buildings=0;this.estimated=0
  this.qualityStats={roofs:0,inferredRoofs:0,crowns:0,cargo:0,coarseElevation:0}
  const selected=new Set()
  const collect=plan=>{
   const result=resolveCoverage(plan.terrain,tile=>!!this.land.get(tile))
   for(const tile of result.selection){
    tile.firstVisible??=now
    const item=this.land.get(tile)
    if(item.coarseElevation&&!selected.has(tile))this.qualityStats.coarseElevation++
    if(item.cargo&&!selected.has(tile))this.qualityStats.cargo+=item.cargo.count
    sources.add(item.source)
    selected.add(tile)
   }
   for(const tile of plan.buildings){
    const item=this.city.get(tile)
    if(!item?.mesh)continue
    const t=residentRaster(this.land,tile.base)
    if(!t)continue
    const {map,crop,source}=this.land.get(t)
    const n=2**(tile.base.z-t.z)
    item.uniforms.ortho.value=map
    item.crop.set(crop.x+(tile.base.x%n)*crop.z/n,crop.y+(tile.base.y%n)*crop.z/n,crop.z/n)
    if(!selected.has(tile)){
     this.buildings+=item.count;this.estimated+=item.estimated
     this.qualityStats.roofs+=item.roofs
     this.qualityStats.inferredRoofs+=item.inferredRoofs
    }
    sources.add(source)
    selected.add(t);selected.add(tile)
    tile.firstVisible??=now
    result.selection.push(tile)
   }
   for(const tile of plan.trees){
    const item=this.trees.get(tile)
    if(!item?.mesh||!residentRaster(this.land,tile.base))continue
    if(!selected.has(tile))this.qualityStats.crowns+=item.count
    selected.add(tile)
    tile.firstVisible??=now
    result.selection.push(tile)
   }
   return result
  }
  const primary=collect(main),secondary=collect(overhead)
  this.partial.set(primary.patches,secondary.patches)
  const reflective=high&&agl<920&&!!view&&primary.selection.some(t=>t.base&&!t.tree&&this.city.get(t)?.reflective&&
   view.eye.distanceTo(t.base.center)-t.base.boundingSphere.radius<2250)
  this.lightPlan={frame,agl,height,now,reflective,high,casters:[...selected].filter(t=>t.base||this.land.get(t)?.cargo)}
  this.planRoofs=prepareRoofs(selected,t=>this.land.get(t))
  this.selection=primary.selection
  this.globe=secondary.selection
  this.covered=primary.covered&&secondary.covered
  this.scene.matrix.copy(frame.toLocal)
  // Prefer dropping distant buildings to leaving a hole in either camera.
  for(const tile of [...main.detail,...overhead.detail,...buildings,...trees,...roofs])selected.add(tile)
  this.trees.trim(Math.min(64*2**20,budget*.05),selected)
  const remaining=budget-this.layouts.bytes-this.partial.bytes-this.trees.bytes-this.roofs.bytes-this.bridges.bytes-this.shadows.bytes-this.skyline.bytes
  this.city.trim(Math.max(remaining*.27,remaining-this.land.bytes),selected)
  this.land.trim(remaining-this.city.bytes,selected)
 }
 render(renderer,view,overhead,sun){
  if(this.planRoofs){
   this.roofs.update(renderer,this.planRoofs,this.city)
   this.planRoofs=null
  }
  const scene=this.scene
  scene.clear()
  const logFar=Math.log2(1+view.camera.far)
  const sunEye=vector.set(sun.x,sun.z,-sun.y).transformDirection(view.camera.matrixWorldInverse)
  const shadows=this.shadows,skyline=this.skyline
  if(this.lightPlan){
   const plan=this.lightPlan
   // Both depth passes share one list. Only the directional shadow
   // includes trees, freight and bridges.
   const limit=Math.min(10500,plan.agl*5+4000)
   for(const tile of plan.casters){
    if(!tile.base||tile.tree||tile.base.center.distanceTo(plan.frame.center)>limit)continue
    scene.add(this.city.get(tile).mesh)
   }
   const previous=skyline.captures
   skyline.update(renderer,scene,{...plan,sun,streaming:this.city.pending>0})
   if(skyline.captures!==previous)this.version++
   this.qualityStats.skylinePasses=skyline.captures
   for(const tile of plan.casters){
    if(tile.base&&!tile.tree||(tile.base??tile).center.distanceTo(plan.frame.center)>limit)continue
    scene.add(tile.tree?this.forest.caster(this.trees.get(tile)):this.land.get(tile).cargo.mesh)
   }
   this.bridges.add(scene,view,overhead?896:this.height,sunEye)
   const last=shadows.captures
   shadows.update(renderer,scene,{...plan,sun,streaming:this.city.pending+this.trees.pending>0})
   if(shadows.captures!==last)this.version++
   this.lightPlan=null
   this.qualityStats.shadowPasses=shadows.captures
   scene.clear()
  }
  const matrix=shadows.forEye(this.frame,view.camera)
  const skylineMatrix=skyline.forEye(this.frame,view.camera)
  for(const layer of [this.freight,this.forest]){
   layer.material.uniforms.sunEye.value.copy(sunEye)
   layer.material.uniforms.logFar.value=logFar
  }
  for(const tile of overhead?this.globe:this.selection){
   if(tile.tree){
    const tree=this.trees.get(tile)
    const distance=Math.max(1,view.eye.distanceTo(tile.base.center))
    const pixels=(overhead?896:this.height)*12/(2*Math.tan(view.fovy*.5)*distance)
    this.forest.detail(tree,pixels,overhead)
    scene.add(tree.mesh)
    continue
   }
   const item=tile.base?this.city.get(tile):this.land.get(tile)
   if(!item?.mesh)continue
   item.uniforms.cityMatrix.value=matrix
   item.uniforms.cityDepth.value=shadows.target?.depthTexture??null
   item.uniforms.citySettings.value=shadows.settings
   item.uniforms.logFar.value=logFar
   item.uniforms.sunEye.value.copy(sunEye)
   if(tile.base){
    item.uniforms.skylineDepth.value=skyline.target?.depthTexture??null
    item.uniforms.skylineMatrix.value=skylineMatrix
    item.uniforms.skylineWeight.value=skyline.target&&!overhead&&item.reflective?skyline.strength:0
    scene.add(item.mesh)
   }
   else this.partial.draw(scene,tile,item,overhead)
   if(item.cargo)scene.add(item.cargo.mesh)
  }
  const bridges=this.bridges.add(scene,view,overhead?896:this.height,sunEye)
  this.qualityStats[overhead?'globeBridges':'bridges']=bridges
  // Each camera attaches its own subset after the depth passes.
  scene.matrixWorldNeedsUpdate=true
  renderer.render(scene,view.camera)
 }
 releaseGraphics(){
  this.layouts.releaseGraphics()
  for(const item of this.trees.resident.values())item.mesh?.dispose()
  for(const store of [this.land,this.city]){
   for(const item of store.resident.values()){
    item.map?.dispose()
    item.cargo?.mesh.dispose()
    item.mesh?.material.dispose()
    item.mesh?.geometry.dispose()
   }
  }
  this.partial.dispose()
  this.forest.dispose()
  this.freight.dispose()
  this.shadows.dispose()
  this.skyline.dispose()
  this.bridges.dispose()
  this.roofs.dispose()
  this.roofs=new RoofAtlas()
  this.version++
 }
 suspend(){
  this.land.request([],true)
  this.city.request([],true)
  this.trees.request([],true)
 }
 dispose(){
  this.partial.dispose()
  this.forest.dispose()
  this.freight.dispose()
  this.shadows.dispose()
  this.skyline.dispose()
  this.bridges.dispose()
  this.roofs.dispose()
  this.land.clear()
  this.city.clear()
  this.trees.clear()
  this.scene.clear()
  this.selection=[];this.globe=[]
 }
}
