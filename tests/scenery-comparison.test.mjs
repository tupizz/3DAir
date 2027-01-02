import test from 'node:test'
import assert from 'node:assert/strict'
import {schedule,networkDelta} from '../tools/compare-scenery.mjs'

test('the default pilot starts with a matched pair and makes no ion request',()=>{
 const runs=schedule([])
 assert.deepEqual(runs.map(r=>r.engine),['open','webgpu'])
 assert.ok(runs.every(r=>r.city==='manhattan'&&r.resolution==='1080p'&&r.globe))
 assert.throws(()=>schedule(['--city=unknown']))
 assert.throws(()=>schedule(['--pairs=0']))
 assert.throws(()=>schedule(['--city=manhattan','--matrix']))
})

test('matrix pairs alternate order and cover each camera with the globe open and closed',()=>{
 const list=schedule(['--matrix','--pairs=2','--cesium'])
 assert.equal(list.length,3*2*2*2*3)
 const unique=new Map()
 for(const {engine,city,resolution,globe,round} of list){
  const key=[city,resolution,globe,round].join('/')
  if(!unique.has(key))unique.set(key,[])
  unique.get(key).push(engine)
 }
 assert.equal(unique.size,24)
 for(const [key,order] of unique){
  assert.deepEqual(order,key.endsWith('/1')?['open','webgpu','cesium']:['cesium','webgpu','open'])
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
