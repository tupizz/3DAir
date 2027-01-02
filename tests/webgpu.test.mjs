import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {PerspectiveCamera} from 'three'
import {localFrame,viewInSpace} from '../src/earth/geodesy.js'
import {Coverage} from '../src/earth/coverage.js'
import {imageryZoom} from '../src/earth/raster.js'
import {instantiateCore} from '../src/webgpu/core.js'

const compiled={skip:!existsSync('.local/scenery-engine.wasm')}
test('the compiled selector and the open terrain contract cover the same leaves and parents',compiled,async()=>{
 const core=await instantiateCore(readFileSync('.local/scenery-engine.wasm'))
 const a=new Coverage(),b=core.coverage
 for(const [lat,lon,alt,ground] of [[40.735,-73.981,803,0],[40.71,-74.15,180,0],[39.4,-106.1,9700,2450],[0,179.98,1600,0]]){
  const frame=localFrame({lat,lon},alt)
  for(const az of [0,179.99,0,56,270,360]){
   const globe=az===360
   const camera=new PerspectiveCamera(globe?120:33,globe?1:16/9,.5,globe?20000:160000)
   if(globe){camera.up.set(0,0,-1);camera.position.set(0,2400,0)}
   else camera.position.set(100*Math.sin(az*Math.PI/180),12,100*Math.cos(az*Math.PI/180))
   camera.lookAt(0,0,0)
   const view=viewInSpace(camera,frame)
   for(const buildings of [false,true]){
    const options={view,ground,height:globe?896:1080,disk:globe?4200:0,
     ...(buildings?{buildings,minZoom:14,maxZoom:()=>14,rangeLimit:7500}:{maxZoom:imageryZoom})}
    const expected=a.select(options),actual=b.select(options)
    assert.deepEqual(actual.leaves.map(x=>x.id),expected.leaves.map(x=>x.id))
    assert.deepEqual(actual.branches.map(x=>x.tile.id),expected.branches.map(x=>x.tile.id))
    for(const plan of [actual,expected])for(const tile of plan.leaves){
     tile.low=ground-17;tile.high=ground+100
    }
    for(const node of actual.branches)for(const child of node.children)assert.equal(child.tile.parent,node.tile)
   }
  }
 }
})
test('the core groups draw state but binds each mesh and retains instance counts',compiled,async()=>{
 const received=[]
 const core=await instantiateCore(readFileSync('.local/scenery-engine.wasm'))
 core.draw([{pipeline:1,count:36,instances:900},{pipeline:0,count:330,instances:1},{pipeline:1,count:0,instances:3},{pipeline:1,count:6,instances:32}],{
  pipeline:i=>received.push(['p',i]),bind:i=>received.push(['b',i]),draw:(n,k)=>received.push([n,k])
 })
 assert.deepEqual(received,[['p',0],['b',1],[330,1],['p',1],['b',0],[36,900],['b',3],[6,32]])
})

test('an experimental link never requests photo tiles on a regular build',async()=>{
 const {readDisplay}=await import('../src/flight-display.js')
 for(const query of ['engine=webgpu&terrain=photo','']){
  const stored={getItem:k=>k==='3dair.engine'?'webgpu':null}
  assert.deepEqual(readDisplay(new URLSearchParams(query),stored),{engine:'open',mode:'terrain',resolution:'1080p'})
 }
 assert.equal(readDisplay(new URLSearchParams('engine=cesium'),{getItem:()=>null}).engine,'cesium')
})

test('the Rust scheduler bounds writes, splits large cells and skips cancelled entries',compiled,async()=>{
 const core=await instantiateCore(readFileSync('.local/scenery-engine.wasm'))
 const tasks=[
  {size:64,priority:2},{size:200,priority:1},{size:36,priority:0},{size:0,priority:0}
 ]
 const chunks=[]
 for(let frame=0;frame<4;frame++){
  let issued=0
  core.upload(tasks,88,(index,n)=>{
   assert.ok(n>0&&n<=tasks[index].size&&n%4===0)
   issued+=n;tasks[index].size-=n
   chunks.push([frame,index,n])
  })
  assert.ok(issued<=88)
 }
 assert.deepEqual(chunks,[[0,2,36],[0,1,52],[1,1,88],[2,1,60],[2,0,28],[3,0,36]])
 assert.equal(tasks.reduce((s,t)=>s+t.size,0),0)
})

test('a cancelled transfer releases its partial input and cannot become visible',async()=>{
 const {Transfers}=await import('../src/webgpu/transfers.js')
 const dropped=[],writes=[]
 const queue=new Transfers({upload(tasks,bytes,copy){copy(0,Math.min(tasks[0].size,bytes))}})
 const abort=new AbortController()
 const promise=queue.add({size:128,write:(at,n)=>writes.push([at,n]),release:()=>dropped.push(true)},1,abort.signal)
 queue.flush(48)
 assert.equal(queue.pending,1)
 abort.abort()
 await assert.rejects(promise,{name:'AbortError'})
 assert.equal(queue.pending,0)
 queue.flush(48)
 assert.deepEqual(writes,[[0,48]])
 assert.deepEqual(dropped,[true])
})

test('a row too large for the remaining budget leaves room for other tiles',compiled,async()=>{
 const core=await instantiateCore(readFileSync('.local/scenery-engine.wasm'))
 const writes=[]
 core.upload([{size:8192,alignment:2048,priority:0},{size:4096,priority:1}],4095,(i,n)=>writes.push([i,n]))
 assert.deepEqual(writes,[[0,2048],[1,2044]])
})

test('disposing pending requests also rejects work that was cancelled before submission',async()=>{
 const {Transfers}=await import('../src/webgpu/transfers.js')
 const queue=new Transfers({upload(){assert.fail('nothing may be submitted')}})
 let freed=0
 const make=()=>({size:12,release:()=>freed++})
 await assert.rejects(queue.add(make(),1,AbortSignal.abort()),{name:'AbortError'})
 const requests=[queue.add(make(),0),queue.add(make(),1)]
 queue.dispose()
 await Promise.all(requests.map(p=>assert.rejects(p,{name:'AbortError'})))
 assert.equal(freed,3)
 assert.equal(queue.pending,0)
})
