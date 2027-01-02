import test from 'node:test'
import assert from 'node:assert/strict'
import {PassTimes} from '../src/webgpu/timing.js'

// The browser pilot checks actual timestamps. This queue returns known
// values so a delayed map, a stale read or a missing pass is observable.
function clock(t){
 globalThis.GPUBufferUsage={QUERY_RESOLVE:1,COPY_SRC:2,COPY_DST:4,MAP_READ:8}
 globalThis.GPUMapMode={READ:1}
 t.after(()=>{delete globalThis.GPUBufferUsage;delete globalThis.GPUMapMode})
 const stats={},maps=[]
 const device={
  createQuerySet({count}){return {count,destroy(){}}},
  createBuffer({size}){
   const data=new BigUint64Array(size/8)
   return {data,mapAsync:()=>new Promise(done=>maps.push(done)),
    getMappedRange:()=>data.buffer,unmap(){},destroy(){}}
  }
 }
 const encoder={
  resolveQuerySet(set,start,count,result){
   assert.equal(start,0)
   assert.ok(count<=set.count)
   for(let i=0;i<count;i++)result.data[i]=BigInt(i*i*1000000)
  },
  copyBufferToBuffer(a,start,b,end,n){
   assert.equal(start,0);assert.equal(end,0)
   b.data.set(a.data.subarray(0,n/8))
  }
 }
 const timer=new PassTimes(device,stats)
 t.after(()=>timer.dispose())
 return {timer,encoder,stats,maps}
}

test('one submission returns a duration for every image level before the next flight pass',async t=>{
 const {timer,encoder,stats,maps}=clock(t)
 const image=timer.begin('imagery',3)
 const descriptors=[0,1,2].map(i=>timer.level(image,i))
 assert.deepEqual(descriptors.map(v=>[v.beginningOfPassWriteIndex,v.endOfPassWriteIndex]),[[0,1],[2,3],[4,5]])
 timer.end(encoder,image)
 timer.submitted({})
 assert.equal(maps.length,0)
 timer.submitted(encoder)
 assert.equal(maps.length,1)
 assert.deepEqual(stats.passes,[])
 maps.shift()()
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(stats.passes.map(p=>p.slice(2)),[[1,'imagery'],[5,'imagery'],[9,'imagery']])
 const next=timer.begin('ground')
 timer.end(encoder,next)
 timer.submitted(encoder)
 maps.shift()()
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(stats.passes.slice(3).map(p=>p.slice(2)),[[1,'ground']])
 assert.equal(stats.missedQueries,0)
})

test('a full queue drops measurements without blocking the renderer',t=>{
 const {timer,stats}=clock(t)
 let dropped=0
 for(let i=0;i<128;i++){
  const entry=timer.begin('imagery',4)
  if(!entry){dropped+=4;assert.equal(timer.level(entry,2),undefined)}
 }
 assert.ok(dropped>0&&dropped<512)
 assert.equal(stats.missedQueries,dropped)
})
