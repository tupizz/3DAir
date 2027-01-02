import test from 'node:test'
import assert from 'node:assert/strict'
import {schedule,networkDelta,validFrame} from '../tools/compare-scenery.mjs'

test('the partial pilot checks both controls with the globe closed and no ion requests',()=>{
 const runs=schedule([])
 assert.deepEqual(runs.map(r=>r.variant),['open','webgpu','ground'])
 assert.ok(runs.every(r=>r.city==='manhattan'&&r.resolution==='1080p'&&!r.globe))
 assert.deepEqual(runs.map(r=>r.engine),['open','webgpu','open'])
 assert.deepEqual(runs.map(r=>r.groundOnly),[false,true,true])
 assert.throws(()=>schedule(['--city=unknown']))
 assert.throws(()=>schedule(['--pairs=0']))
 assert.throws(()=>schedule(['--city=manhattan','--matrix']))
})

test('the pilot alternates order at every camera and resolution',()=>{
 const list=schedule(['--matrix','--pairs=2','--cesium'])
 assert.equal(list.length,3*2*2*4)
 const unique=new Map()
 for(const {variant,city,resolution,globe,round} of list){
  const key=[city,resolution,globe,round].join('/')
  if(!unique.has(key))unique.set(key,[])
  assert.equal(globe,false)
  unique.get(key).push(variant)
 }
 assert.equal(unique.size,12)
 for(const [key,order] of unique){
  assert.deepEqual(order,key.endsWith('/1')?['open','webgpu','ground','cesium']:['cesium','ground','webgpu','open'])
 }
})

test('network deltas preserve incomplete readings and count actual repeated transfers',()=>{
 const then={bytes:100,cached:0,unavailable:1,repeat:2,repeatBytes:71,responses:4,failed:0,aborted:0}
 const now={bytes:340,cached:1,unavailable:2,repeat:3,repeatBytes:103,responses:7,failed:0,aborted:1}
 assert.deepEqual(networkDelta(now,then),{
  bytes:240,cached:1,unavailable:1,repeat:1,repeatBytes:32,responses:3,failed:0,aborted:1
 })
 assert.equal(networkDelta({...now,repeat:null,repeatBytes:null},then).repeat,null)
})

test('the two ground-only runs must draw at full resolution without claiming a first aircraft',()=>{
 const [open,gpu,ground]=schedule([])
 const frame={engine:'open',activeGlobe:false,paint:true,credits:true,firstAircraft:1984,
  buffer:[1920,1080],aircraftBuffer:[1920,1080],detail95:891,terrain95:749,
  renderer:'Hardware',net:{failed:0},activity:{main:180}}
 assert.equal(validFrame(open,frame),true)
 assert.equal(validFrame(open,{...frame,firstAircraft:null}),false)
 assert.equal(validFrame(ground,frame),false)
 const terrain={...frame,firstAircraft:null}
 assert.equal(validFrame(ground,terrain),true)
 assert.equal(validFrame(gpu,terrain),false)
 const native={...terrain,engine:'webgpu',gpu:{draws:281,wasmBytes:37594}}
 assert.equal(validFrame(gpu,native),true)
 for(const fault of [{gpu:null},{terrain95:null},{renderer:'SwiftShader'},{lost:true},
  {activeGlobe:true},{paint:false},{credits:false},{buffer:[1600,900]},{aircraftBuffer:[1600,900]}]){
  assert.equal(validFrame(gpu,{...native,...fault}),false)
 }
})
