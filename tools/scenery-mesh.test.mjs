// The optional Rust comparison runs these checks before opening a browser.
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {extrude} from '../src/earth/buildings.js'
import {BuildingMesh} from '../src/earth/wasm-building.js'
const bytes=readFileSync(process.env.MESH_WASM)
const {instance}=await WebAssembly.instantiate(bytes)
const mesh=new BuildingMesh(instance.exports)
const box=[[0,0],[64,0],[64,40],[0,40],[0,0]]
const court=[[16,12],[16,25],[44,25],[44,12],[16,12]]
const column=[[10,1],[26,1],[40,12],[14,14],[2,12],[10,1]]
const feature=(properties,outer=box,...holes)=>({
 type:3,extent:4096,properties,loadGeometry:()=>[outer,...holes].map(path=>path.map(([x,y])=>({x,y})))
})
const layer=features=>({length:features.length,feature:i=>features[i]})
function check(tile,features){
 const h=(u,v)=>u*13+v*7-31.25
 const layers={building:layer(features)}
 const expected=extrude(tile,layers,h)
 const actual=extrude(tile,layers,h,mesh)
 assert.equal(actual.count,features.length)
 for(const key of ['indices','color','uv','wall','count','roofs','reflective','inferredRoofs','estimated','center']){
  assert.deepEqual(actual[key],expected[key],key)
 }
 assert.equal(actual.positions.length,expected.positions.length)
 for(let i=0;i<actual.positions.length;i++)assert.ok(Math.abs(actual.positions[i]-expected.positions[i])<=.00025)
 return actual
}

const tile={x:4825,y:6157,z:14,width:1854}
test('walls, courtyards, gables, ridges, pyramids and sloped glass preserve the rendered mesh',()=>{
 const narrow=box.map(([x,y])=>[x*.4375,y])
 const grid=check(tile,[
  feature({id:'base',height:34,min_height:5,facade_material:'brick'},box,court),
  feature({id:'angle',height:16,roof_shape:'gabled',roof_height:3},narrow),
  feature({id:'gable',height:13,roof_shape:'gabled',roof_height:1}),
  feature({id:'house',class:'detached'},narrow),
  feature({id:'ridge',height:27,roof_shape:'hipped',roof_height:4}),
  feature({id:'point',height:52,roof_shape:'pyramidal',roof_height:12},column),
  feature({id:'pyramid',height:18,roof_shape:'pyramidal'}),
  ...['glass','tile'].map(roof_material=>feature({id:roof_material,height:47,
   roof_shape:'skillion',roof_height:3,roof_direction:20,roof_material,
   '@geometry_source':'OpenStreetMap',facade_material:'glass'},column))
 ])
 assert.ok(grid.reflective)
 assert.equal(grid.roofs,8)
 assert.equal(grid.inferredRoofs,2)
})
test('growing a cell cannot corrupt earlier results, including empty output and large indices',()=>{
 const original=check(tile,[feature({height:17})])
 const first=original.positions.slice()
 const many=check({...tile,x:15000,y:11322},Array.from({length:3500},(_,id)=>feature({id,height:30})))
 assert.ok(many.indices.some(i=>i>65535))
 assert.equal(check(tile,[]).positions.length,0)
 assert.deepEqual(original.positions,first)
 check(tile,[feature({height:17})])
})
