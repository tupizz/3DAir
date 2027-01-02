import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {PerspectiveCamera} from 'three'
import {Coverage,resolveCoverage} from '../src/earth/coverage.js'
import {localFrame,viewInSpace} from '../src/earth/geodesy.js'
import {imageryZoom} from '../src/earth/raster.js'
import {instantiateCore} from '../src/webgpu/core.js'

const file='.local/scenery-engine.wasm'
const compiled={skip:!existsSync(file)}
const core=()=>instantiateCore(readFileSync(file))

function viewAt(lat,lon,alt,heading=0,fov=33){
 const camera=new PerspectiveCamera(fov,16/9,.5,160000)
 const yaw=heading*Math.PI/180
 camera.position.set(110*Math.sin(yaw),23,110*Math.cos(yaw))
 camera.lookAt(0,0,0)
 return viewInSpace(camera,localFrame({lat,lon},alt))
}
const manhattan={view:viewAt(40.735,-73.981,805),height:1080,ground:0,maxZoom:imageryZoom}

function tree(plan){
 const encode=node=>[node.tile.id,node.children?.map(encode)]
 return plan.roots.map(encode)
}
function visible(plan,loaded){
 const {selection,patches,covered}=resolveCoverage(plan,t=>loaded.has(t.id))
 return {selection:selection.map(t=>t.id),covered,
  patches:[...patches].map(([t,regions])=>[t.id,regions.map(r=>r.id)])}
}

test('repeated native selections reuse survey bounds and cross the bridge in batches',compiled,async t=>{
 const native=WebAssembly.instantiate
 let calls=0
 t.mock.method(WebAssembly,'instantiate',function(bytes,imports){
  for(const [name,fn] of Object.entries(imports.scene))imports.scene[name]=(...args)=>{calls++;return fn(...args)}
  return native(bytes,imports)
 })
 const {coverage}=await core()
 const first=coverage.select(manhattan)
 assert.ok(first.leaves.length>40)
 calls=0
 const next=coverage.select(manhattan)
 assert.deepEqual(tree(next),tree(first))
 assert.ok(calls<10,'a fixed terrain pass should need only camera and result batches, saw '+calls)
 for(const [i,tile] of next.leaves.entries())assert.equal(tile,first.leaves[i])
})

test('moving, refining and changing the available parent still match open coverage',compiled,async()=>{
 const reference=new Coverage(),{coverage}=await core()
 const loaded=new Set()
 const check=options=>{
  const expected=reference.select(options),actual=coverage.select(options)
  assert.deepEqual(tree(actual),tree(expected))
  assert.deepEqual(visible(actual,loaded),visible(expected,loaded))
  for(const [i,{range,pixels,tile}] of actual.branches.entries()){
   const other=expected.branches[i]
   assert.equal(tile.id,other.tile.id)
   assert.ok(Math.abs(other.range-range)<1e-6)
   assert.ok(Math.abs(other.pixels-pixels)<1e-5)
  }
  return expected
 }
 for(const [lat,lon,alt,ground] of [[40.735,-73.981,805,0],[-23.55,-46.636,1330,780],
  [-22.912,-43.20,790,8],[46.6,8.2,4250,2050],[7,179.993,2100,0]]){
  const options={view:viewAt(lat,lon,alt),height:1080,ground,maxZoom:imageryZoom}
  const plan=check(options)
  const ids=plan.branches.filter(({tile})=>tile.z>=10).map(n=>n.tile.id)
  for(const [i,id] of ids.entries()){
   if(i%2===0)loaded.add(id)
   for(const store of [reference,coverage]){
    const tile=store.tiles.get(id)
    tile.low=ground-250
    tile.high=ground+750
   }
  }
  check(options)
  loaded.clear()
  check({...options,height:2160,threshold:620})
  check({...options,view:viewAt(lat,lon,alt,179.7,52),ground:ground+110})
  check({...options,minZoom:14,buildings:true,maxZoom:()=>14,rangeLimit:6000})
  let maximum=12
  const custom={...options,maxZoom:()=>maximum}
  check(custom)
  maximum=15
  check(custom)
  for(const id of ids)for(const store of [reference,coverage]){
   const tile=store.tiles.get(id)
   tile.low=tile.high=undefined
  }
  check(options)
 }
})

test('a long absence drops stale bounds but keeps residents and their ancestry intact',compiled,async()=>{
 const {coverage}=await core()
 const initial=coverage.select(manhattan)
 const resident=initial.leaves[0],retired=initial.leaves.at(-1)
 resident.structure={resident:true}
 const remote={...manhattan,view:viewAt(-33.8,151.2,6000),threshold:1200}
 for(let i=0;i<270;i++)coverage.select(remote)
 assert.equal(coverage.tiles.get(resident.id),resident)
 assert.equal(coverage.tiles.has(retired.id),false)
 const expected=new Coverage().select(manhattan)
 const returned=coverage.select(manhattan)
 assert.deepEqual(tree(returned),tree(expected))
 assert.ok(returned.leaves.includes(resident))
 assert.notEqual(coverage.tiles.get(retired.id),retired)
 for(let tile=resident;tile;tile=tile.parent)assert.equal(coverage.tiles.get(tile.id),tile)
 // A late response for a discarded identity must never dirty its replacement.
 retired.low=9700;retired.high=9900
 assert.deepEqual(tree(coverage.select(manhattan)),tree(expected))
})
