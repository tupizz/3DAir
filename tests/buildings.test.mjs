import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {buildingShape,extrude,buildingSource} from '../src/earth/buildings.js'

const layer=features=>({length:features.length,feature:i=>features[i]})
const square=[[0,0],[128,0],[128,128],[0,128],[0,0]]
const hole=[[35,35],[35,93],[93,93],[93,35],[35,35]]
const polygon=(properties,...rings)=>({type:3,extent:4096,properties,
 loadGeometry:()=>rings.map(ring=>ring.map(([x,y])=>({x,y})))})
const tile={x:8192,y:8192,z:14,width:2446}
test('building dimensions distinguish measured heights, levels, basements and estimates',()=>{
 assert.equal(buildingShape({height:22,num_floors:4}).top,22)
 assert.equal(buildingShape({num_floors:10}).top,32)
 assert.ok(buildingShape({}).estimated)
 assert.equal(buildingShape({is_underground:true}),null)
 assert.equal(buildingShape({height:0}),null)
 assert.equal(buildingShape({height:2,min_height:3}),null)
})
test('roof holes stay open and exterior triangles face away from Earth',()=>{
 const grid=extrude(tile,{building:layer([polygon({height:30},square,hole)])},()=>-11)
 assert.equal(grid.count,1)
 const point=i=>new Vector3().fromArray(grid.positions,3*i).add(grid.center)
 let area=0
 for(let i=0;i<grid.indices.length;i+=3){
  const [a,b,c]=grid.indices.slice(i,i+3)
  if(grid.wall[2*a+1]>=0)continue
  const [p,q,r]=[a,b,c].map(point)
  assert.ok(q.sub(p).cross(r.sub(p)).dot(p)>0)
  const [u,v,w]=[a,b,c].map(k=>grid.uv.slice(2*k,2*k+2))
  area+=Math.abs((v[0]-u[0])*(w[1]-u[1])-(w[0]-u[0])*(v[1]-u[1]))/2
 }
 assert.ok(Math.abs(area-(128**2-58**2)/4096**2)<1e-8)
 assert.ok(Math.abs(point(0).x-6378156)<.01)
})
test('mapped parts replace their shell without losing buildings with missing parts',()=>{
 const grid=extrude(tile,{building:layer([polygon({id:'A',has_parts:true},square),
  polygon({id:'B',has_parts:true},square),polygon({is_underground:true},square)]),
  building_part:layer([polygon({building_id:'A',height:78,min_height:10},square)])},()=>11)
 assert.equal(grid.count,2)
 assert.equal(grid.estimated,1)
 assert.ok(grid.positions.every(Number.isFinite))
})
test('the remote reader requires an exact byte range and rejects whole archives',async()=>{
 let requested
 const source=buildingSource('https://example.invalid/city',async (url,{headers})=>{
  requested=headers.range
  return new Response(new Uint8Array(8),{status:200})
 })
 await assert.rejects(source.getBytes(80,8))
 assert.equal(requested,'bytes=80-87')
 await assert.rejects(source.getBytes(0,128*1024**2))
 assert.equal(requested,'bytes=80-87')
})

test('archive ranges skip the HTTP cache and cancel independently on a turn',async()=>{
 const requests=[],bytes=[]
 const source=buildingSource('https://example.invalid/city',async (url,init)=>{
  const request=new Request(url,init)
  requests.push(request)
  if(request.headers.get('range')==='bytes=8-15')return new Promise((resolve,reject)=>{
   request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true})
  })
  return new Response(new Uint8Array([3,1,4]),{status:206,headers:{etag:'"v1"'}})
 },n=>bytes.push(n))
 const away=new AbortController()
 const stale=source.getBytes(8,8,away.signal)
 const visible=source.getBytes(20,3)
 away.abort()
 await assert.rejects(stale,{name:'AbortError'})
 const {data,etag}=await visible
 assert.deepEqual(new Uint8Array(data),new Uint8Array([3,1,4]))
 assert.equal(etag,'"v1"')
 assert.deepEqual(bytes,[3])
 assert.deepEqual(requests.map(r=>[r.headers.get('range'),r.cache]),[
  ['bytes=8-15','no-store'],['bytes=20-22','no-store']
 ])
})

test('mapped material, paint and floor count take priority over a regional facade',async()=>{
 const {facade}=await import('../src/earth/architecture.js')
 const tagged=facade({height:44,min_height:4,num_floors:10,facade_material:'brick',facade_color:'#7b4031'},900)
 assert.equal(tagged.finish,'brick')
 assert.equal(tagged.floor,4)
 assert.deepEqual(tagged.color,[123,64,49])
 assert.equal(facade({height:12,class:'warehouse'},400).finish,'industrial')
 assert.equal(facade({height:12,facade_material:'glass'},400).finish,'glass')
 assert.notDeepEqual(facade({id:'A',height:19},300).color,facade({id:'B',height:19},300).color)
 assert.deepEqual(facade({id:'A',height:19},300),facade({id:'A',height:19},300))
 assert.ok(Number.isFinite(facade({height:12,num_floors:0},90).floor))
})
test('a fitted gable ends at the reported ridge height, with two lower eaves and outward slopes',()=>{
 const box=[[120,180],[168,180],[168,196],[120,196],[120,180]]
 const result=extrude(tile,{building:layer([polygon({height:14,roof_shape:'gabled',roof_height:3},box)])},()=>0)
 assert.equal(result.roofs,1)
 assert.equal(result.inferredRoofs,0)
 const point=i=>new Vector3().fromArray(result.positions,3*i).add(result.center)
 const heights=[]
 for(let i=0;i<result.indices.length;i+=3){
  const [a,b,c]=result.indices.slice(i,i+3)
  if(result.wall[2*a+1]!==-1)continue
  const [p,q,r]=[a,b,c].map(point)
  heights.push(...[p,q,r].map(v=>Math.round(v.length()-6378137)))
  assert.ok(q.sub(p).cross(r.sub(p)).dot(p)>0)
 }
 assert.deepEqual(new Set(heights),new Set([11,14]))
 assert.equal(heights.length,12)
})
test('only plausible, simple houses receive an inferred pitched roof',()=>{
 const rect=[[0,0],[26,0],[26,12],[0,12],[0,0]]
 const grid=extrude(tile,{building:layer([
  polygon({class:'detached',height:8},rect),
  polygon({class:'detached',height:8,roof_shape:'flat'},rect),
  polygon({height:20,roof_shape:'hipped'},square,hole),
  polygon({class:'warehouse',height:9},rect),
  polygon({height:5,roof_shape:'gabled',roof_height:11},rect),
  polygon({height:12,roof_shape:'pyramidal',roof_height:4},rect)
 ])},()=>-8)
 assert.equal(grid.count,6)
 assert.equal(grid.roofs,2)
 assert.equal(grid.inferredRoofs,1)
 assert.ok(grid.positions.every(Number.isFinite))
 assert.ok(grid.indices.every(i=>i<grid.positions.length/3))
})
test('buried walls keep the first occupied floor above street level',()=>{
 const {wall}=extrude(tile,{building:layer([polygon({height:12,num_floors:3},square)])},()=>0)
 const rises=Array.from(wall).filter((n,i)=>i%2&&n>=0)
 assert.ok(Math.min(...rises)<8)
 assert.ok(Math.abs(Math.max(...rises)-8-3*3.2)<.001)
})

test('a mapped single slope drops toward the bearing, including walls and the glass material',()=>{
 // Synthetic tower with two edges on a 417 m rim, one low corner at 55 m.
 const facet=[[128,64],[64,128],[64,0],[128,64]]
 const props={height:417,min_height:33.5,roof_shape:'skillion',roof_height:362,
  '@geometry_source':'OpenStreetMap',roof_direction:90,roof_material:'glass',facade_material:'glass'}
 const g=extrude(tile,{building_part:layer([polygon(props,facet)])},()=>0)
 assert.equal(g.roofs,1)
 assert.equal(g.inferredRoofs,0)
 const h=i=>Math.round(new Vector3().fromArray(g.positions,3*i).add(g.center).length()-6378137)
 const upper=[]
 for(let i=0;i<g.wall.length/2;i++){
  const metres=h(i)
  if(metres<35)continue
  assert.ok(g.wall[i*2+1]>8,'use window coordinates on the sloping glass face')
  assert.equal(metres,g.uv[2*i]===128/4096?55:417)
  upper.push(metres)
 }
 assert.ok(upper.length>=9)
 const highs=upper.filter(n=>n===417)
 assert.equal(highs.length,6)
})

test('an OSM roof bearing is clockwise from north and unresolved slopes retain their footprint',()=>{
 const props={height:31,roof_direction:0,'@geometry_source':'OpenStreetMap',roof_height:8,roof_shape:'skillion'}
 const fit=(p,rings=[square])=>extrude(tile,{building:layer([polygon(p,...rings)])},()=>0)
 const grid=fit(props)
 assert.equal(grid.roofs,1)
 for(let i=0;i<4;i++){
  const point=new Vector3().fromArray(grid.positions,3*i).add(grid.center)
  assert.equal(Math.round(point.length()-6378137),grid.uv[i*2+1]===0?23:31)
 }
 assert.equal(fit({...props,roof_direction:undefined}).roofs,0)
 assert.equal(fit({...props,roof_height:32}).roofs,0)
 assert.equal(fit({...props,'@geometry_source':'unspecified'}).roofs,0)
 assert.equal(fit(props,[square,hole]).roofs,0)
})
test('a convex mast tapers to a single apex and a concave roof stays flat',()=>{
 const ring=[[12,0],[24,0],[36,12],[36,24],[24,36],[12,36],[0,24],[0,12],[12,0]]
 const props={height:541,min_height:420,roof_height:80,roof_shape:'pyramidal',facade_material:'metal'}
 const get=ring=>extrude(tile,{building_part:layer([polygon(props,ring)])},()=>0)
 const g=get(ring)
 assert.equal(g.roofs,1)
 const heights=[]
 for(let i=0;i<g.positions.length/3;i++)heights.push(Math.round(new Vector3().fromArray(g.positions,3*i).add(g.center).length()-6378137))
 assert.equal(heights.filter(n=>n===541).length,1)
 assert.equal(heights.filter(n=>n===461).length,24)
 assert.equal(g.indices.length,8*3+8*6)
 assert.equal(get([[0,0],[36,0],[36,36],[12,8],[0,36],[0,0]]).roofs,0)
})
test('connected high-rise parts share a support and a storey pitch on sloping ground',()=>{
 const group={height:115,min_height:35,building_id:'A',facade_material:'glass'}
 const edge=[[128,0],[176,64],[128,128],[128,0]]
 const result=extrude(tile,{building_part:layer([
  polygon({...group,roof_direction:90,roof_height:71,roof_shape:'skillion',roof_material:'glass','@geometry_source':'OpenStreetMap'},edge),
  polygon({...group,num_floors:20},square)
 ])},u=>u*520)
 const rise=[],top=[]
 for(let i=0;i<result.positions.length/3;i++)if(result.uv[2*i]===128/4096&&result.wall[i*2+1]>8){
  rise.push(result.wall[i*2+1])
  top.push(new Vector3().fromArray(result.positions,3*i).add(result.center).length())
 }
 assert.ok(rise.length>=8)
 assert.ok(Math.max(...top)-Math.min(...top)<.02)
 assert.ok(rise.every(y=>Math.abs(y-(8+20*3.2))<.001))
})

test('only an upper glass or tower facade can activate a skyline capture',()=>{
 const reflective=props=>extrude(tile,{building:layer([polygon(props,square)])},()=>0).reflective
 assert.equal(reflective({height:210,facade_material:'glass'}),true)
 assert.equal(reflective({height:115,facade_material:'brick'}),false)
 assert.equal(reflective({height:15,facade_material:'glass'}),false)
 assert.equal(reflective({class:'warehouse',height:40}),false)
})
