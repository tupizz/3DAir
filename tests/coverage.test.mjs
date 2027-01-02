import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {localFrame,project,viewInSpace} from '../src/earth/geodesy.js'
import {Coverage,resolveCoverage} from '../src/earth/coverage.js'
import {TileStore} from '../src/earth/tile-store.js'

function camera(lat,lon,height,bearing=0,pitch=25,fov=33){
 const c=new PerspectiveCamera(fov,16/9,.5,110000)
 const frame=localFrame({lat,lon},height)
 const angle=bearing*Math.PI/180
 c.lookAt(Math.sin(angle),-Math.tan(pitch*Math.PI/180),-Math.cos(angle))
 return {frame,view:viewInSpace(c,frame),height:720,ground:0}
}
const has=(list,lat,lon)=>list.some(({x,y,z})=>{
 const p=project(lat,lon,z)
 return Math.floor(p.x)===x&&Math.floor(p.y)===y
})

test('the visible cone selects the right side of a city and wraps at the date line',()=>{
 const coverage=new Coverage()
 const north=coverage.select(camera(40,-74,140))
 const south=coverage.select(camera(40,-74,140,180))
 assert.ok(has(north.leaves,40.003,-74))
 assert.ok(!has(north.leaves,39.85,-74))
 assert.ok(has(south.leaves,39.997,-74))
 assert.ok(!has(south.leaves,40.15,-74))
 const wrap=coverage.select(camera(0,179.999,750,90))
 assert.ok(has(wrap.leaves,0,-179.985))
 assert.ok(wrap.leaves.every(t=>t.x>=0&&t.x<2**t.z))
})

test('a close view keeps distinct tiles across hemispheres and reuses the same parents',()=>{
 const coverage=new Coverage()
 const lat=40.71
 function find(lon,level){
  const args=camera(lat,lon,150,0,89,12)
  const plan=coverage.select({...args,minZoom:level,maxZoom:()=>level})
  const point=project(lat,lon,level)
  const tile=plan.leaves.find(t=>t.x===Math.floor(point.x)&&t.y===Math.floor(point.y))
  assert.ok(tile)
  for(let t=tile;t;t=t.parent){
   const {x,y}=project(lat,lon,t.z)
   assert.equal(t.id,[t.z,Math.floor(x),Math.floor(y)].join('/'))
  }
  return tile
 }
 // The paths differ in a high bit that a 32-bit key would lose at z18.
 const west=find(-74.15,18)
 const east=find(105.85,18)
 assert.notEqual(west,east)
 assert.equal(find(-74.15,17),west.parent)
 assert.equal(find(105.85,18),east)
 assert.equal(find(-74.15,18),west)
})

test('close zoom, cruise and high latitudes bound demand without gaps at screen sample points',()=>{
 const coverage=new Coverage()
 for(const [lat,lon,h,fov] of [[40,-74,150,2],[39,-106,9700,33],[78,20,2600,40],[-23,-46,1300,33]]){
  const args=camera(lat,lon,h,-37,34,fov)
  const plan=coverage.select(args)
  assert.ok(plan.leaves.length<260,plan.leaves.length+' leaves')
  for(const x of [-.94,0,.94])for(const y of [-.93,-.3,.55]){
   const p=new Vector3(x,y,.5).unproject(args.view.camera)
   p.multiplyScalar(-h/p.y)
   assert.ok(has(plan.leaves,lat-p.z/111195,lon+p.x/(111195*Math.cos(lat*Math.PI/180))))
  }
 }
})

test('a missing sibling fills from its parent without removing a sharper visible tile',()=>{
 const a={},b={},base={},c={}
 const plan={roots:[{tile:base,children:[{tile:a},{tile:b,children:[{tile:c}]}]}]}
 const loaded=new Set([base,a])
 const visible=()=>resolveCoverage(plan,t=>loaded.has(t))
 assert.deepEqual(visible().selection,[a,base])
 assert.deepEqual(visible().patches.get(base),[b])
 assert.equal(visible().covered,true)
 loaded.add(b)
 assert.deepEqual(visible().selection,[a,b])
 assert.equal(visible().patches.size,0)
 loaded.add(c)
 assert.deepEqual(visible().selection,[a,c])
 loaded.delete(a);loaded.delete(base)
 assert.equal(visible().covered,false)
 assert.deepEqual(visible().selection,[c])
})

test('a held view partitions a partial hierarchy without overlap or empty quadrants',()=>{
 const parent={x:0,y:0,z:0},child=(tile,i)=>({x:tile.x*2+i%2,y:tile.y*2+(i>>1),z:tile.z+1})
 const branch=(tile,depth)=>depth?{tile,children:[0,1,2,3].map(i=>branch(child(tile,i),depth-1))}:{tile}
 const root=branch(parent,3)
 const leaves=root.children.flatMap(t=>t.children.flatMap(c=>c.children.map(n=>n.tile)))
 const fine=new Set([parent,leaves[1],leaves[5],leaves[62]])
 const {covered,selection,patches}=resolveCoverage({roots:[root]},tile=>fine.has(tile))
 assert.ok(covered)
 assert.deepEqual(new Set(selection),fine)
 const regions=selection.flatMap(tile=>patches.get(tile)??[tile])
 assert.equal(regions.reduce((sum,t)=>sum+4**-t.z,0),1)
 for(const t of leaves){
  const covers=regions.filter(r=>t.x>>(3-r.z)===r.x&&t.y>>(3-r.z)===r.y)
  assert.equal(covers.length,1)
  if(fine.has(t))assert.equal(covers[0],t)
 }
 // The other camera can still show the uncut parent.
 assert.deepEqual(resolveCoverage({roots:[{tile:parent}]},()=>true).selection,[parent])
 assert.equal(patches.get(parent).filter(t=>t.z===1).length,2)
})

const turn=()=>new Promise(resolve=>setImmediate(resolve))
test('two cameras share one request and a hold can only draw resident tiles',async()=>{
 const loaded=[],disposed=[]
 const a={},b={},c={}
 const store=new TileStore({limit:1,load:async tile=>{
  loaded.push(tile)
  return {bytes:10,dispose:()=>disposed.push(tile)}
 }})
 store.request([a,b,a,c],false)
 await turn()
 assert.deepEqual(loaded,[a,b,c])
 assert.equal(store.bytes,30)
 store.request([a,b,{}],true)
 await turn()
 assert.equal(loaded.length,3)
 store.trim(20,new Set([a,b]))
 assert.deepEqual(disposed,[c])
 assert.equal(store.bytes,20)
 store.clear()
 assert.equal(disposed.length,3)
 assert.equal(store.bytes,0)
})
test('a turn keeps visible work, cancels stale work and starts nothing until release',async()=>{
 const jobs=[],disposed=[]
 const store=new TileStore({limit:2,load:(tile,signal)=>new Promise(resolve=>{
  jobs.push({tile,signal,finish:()=>resolve({bytes:10,dispose:()=>disposed.push(tile)})})
 })})
 store.request(['still visible','behind','queued'],false)
 store.request(['still visible','queued','new'],true)
 assert.equal(jobs[0].signal.aborted,false)
 assert.equal(jobs[1].signal.aborted,true)
 jobs[1].finish()
 jobs[0].finish()
 await turn()
 assert.deepEqual(disposed,['behind'])
 assert.deepEqual(jobs.map(job=>job.tile),['still visible','behind'])
 assert.equal(store.pending,0)
 assert.equal(store.get('still visible').bytes,10)
 store.request(['still visible','new'],false)
 assert.deepEqual(jobs.map(job=>job.tile),['still visible','behind','new'])
 // A hidden tab drops all candidates, unlike a transient turn.
 store.request([],true)
 assert.equal(jobs[2].signal.aborted,true)
 jobs[2].finish()
 await turn()
 assert.equal(store.get('new'),undefined)
 store.clear()
})
test('late responses are discarded after a camera change, even when a decoder cannot abort',async()=>{
 const pending=[],release=[]
 const store=new TileStore({limit:1,load:(tile,signal)=>new Promise(resolve=>pending.push({signal,finish:()=>resolve({bytes:50,dispose:()=>release.push(tile)})}))})
 const stale={},next={}
 store.request([stale],false)
 await turn()
 store.request([next],false)
 assert.ok(pending[0].signal.aborted)
 pending[0].finish()
 await turn()
 assert.deepEqual(release,[stale])
 assert.equal(store.bytes,0)
 pending[1].finish()
 await turn()
 assert.equal(store.get(next).bytes,50)
 store.clear()
})
test('a failed visible request does not spin and can recover on the next retry',async()=>{
 let tries=0
 const store=new TileStore({limit:1,load:async()=>{
  if(++tries===1)throw Error('offline')
  return {bytes:20,dispose(){}}
 }})
 const tile={}
 store.request([tile],false,0)
 await turn()
 store.request([tile],false,10)
 await turn()
 assert.equal(tries,1)
 assert.ok(!store.get(tile))
 store.request([tile],false,31000)
 await turn()
 assert.equal(tries,2)
 assert.equal(store.get(tile).bytes,20)
 store.clear()
})

test('a wide north-up view never requests terrain well outside the visible disk',()=>{
 const {view,frame}=camera(40.73,-74.05,24000,0,90,148)
 view.camera.aspect=1
 view.camera.updateProjectionMatrix()
 const disk=86000
 const plan=new Coverage().select({view:viewInSpace(view.camera,frame),height:896,ground:0,disk})
 assert.ok(has(plan.leaves,40.73,-74.05))
 for(const tile of plan.leaves){
  const p=tile.center.clone().applyMatrix4(frame.toLocal)
  assert.ok(Math.hypot(p.x,p.z)<=disk+.85*tile.width,tile.id)
 }
})

test('an ocean crossing bounds empty records without dropping useful layers or the visible cell',async()=>{
 const store=new TileStore({limit:2,maxEmpty:3,load:async tile=>({bytes:tile.bytes,dispose(){}})})
 const city={bytes:3000},empty=Array.from({length:18},()=>({bytes:0}))
 store.request([city,...empty],false)
 await turn()
 store.trim(7000,new Set([empty[0]]))
 assert.equal(store.resident.size,4)
 assert.ok(store.get(city)&&store.get(empty[0])&&store.get(empty[17]))
 store.clear()
 assert.equal(store.resident.size,0)
})

// The first frame may have no clearance fix or a valid one far below
// the mountain ahead. Candidate cells have to include the visible ridge
// before a survey can tighten the actual elevation range.
test('a high valley view includes the nearby ridge even before the first terrain sample',()=>{
 const args=camera(45.956,7.711,5290,304,18)
 for(const ground of [0,1800,3100]){
  const coverage=new Coverage()
  const plan=coverage.select({...args,ground})
  for(const [x,y] of [[-.5,-.8],[.25,-.9],[0,.15],[.72,-.65]]){
   const p=new Vector3(x,y,.5).unproject(args.view.camera)
   p.multiplyScalar((3960-5290)/p.y)
   const lat=45.956-p.z/111195,lon=7.711+p.x/(111195*Math.cos(45.956*Math.PI/180))
   assert.ok(has(plan.leaves,lat,lon),'Missing an on-screen slope at '+[x,y].join(','))
  }
 }
})

test('a speculative mountain bounds check does not refine invisible streets behind the camera',()=>{
 const coverage=new Coverage(),args=camera(40.71,-74.15,150,26,-26)
 const first=coverage.select(args)
 // The whole lens is above the horizon. Unknown hills justify a coarse
 // lookup, but they cannot justify street detail over the entire cone.
 assert.ok(first.leaves.length>0)
 assert.ok(first.leaves.every(t=>t.z<=12))
 for(const t of first.leaves)t.low=t.high=0
 const surveyed=coverage.select(args)
 assert.equal(surveyed.leaves.length,0)
})
