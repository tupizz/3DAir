import test from 'node:test'
import assert from 'node:assert/strict'
import {paired} from '../tools/scenery-pairs.mjs'

function flight(variant,round,ms){
 const phase={camera:{a:128,e:8,z:1},selection:'same',terrain95:ms,
  frame95:17,long:[51,68],peakScene:1310000,activity:{main:24,reused:24,again:0},
  net:{unavailable:0,repeatBytes:0}}
 return {variant,round,city:'manhattan',resolution:'1080p',globe:false,
  phases:{entry:{...phase},turn:{...phase},return:{...phase}}}
}

test('subtract the control in both visit orders and keep the two contrasts separate',()=>{
 const set=[flight('open',1,1200),flight('webgpu',1,800),flight('ground',1,850),flight('cesium',1,1700),
  flight('ground',2,900),flight('webgpu',2,850),flight('open',2,1100)]
 const [result]=paired(set)
 assert.deepEqual(result.rounds,[1,2])
 assert.deepEqual(result.open.terrain95.differences,[-400,-250])
 assert.equal(result.open.terrain95.mean,-325)
 assert.deepEqual(result.ground.terrain95.differences,[-50,-50])
 assert.deepEqual(result.ground.terrain95.interval95,[-50,-50])
 const [low,high]=result.open.terrain95.interval95
 assert.ok(Math.abs(low+1277.97)<.1&&Math.abs(high-627.97)<.1)
 assert.equal(result.open.excess.mean,0)
})

test('a single visit has no interval and missing transfer sizes stay unavailable',()=>{
 const gpu=flight('webgpu',1,900)
 gpu.phases.return.net={unavailable:1,repeatBytes:154}
 const [result]=paired([flight('open',1,1500),gpu,flight('ground',1,1200)])
 assert.equal(result.open.terrain95.interval95,null)
 assert.equal(result.open.repeatBytes,null)
 assert.equal(result.ground.repeatBytes,null)
})

test('reject mismatched cameras, selected cells, incomplete trios and duplicate visits',()=>{
 for(const change of [
  v=>{v[0].phases.return.camera.a+=6},
  v=>{v[2].phases.turn.selection='other'},
  v=>{v.pop()},
  v=>{v.push({...v[1]})},
  v=>{v[0].resolution='4k'},
  v=>{v[2].city='newark'}
 ]){
  const rows=[flight('open',1,1200),flight('webgpu',1,1000),flight('ground',1,1150)]
  change(rows)
  const groups=paired(rows)
  assert.ok(groups.length>=1)
  for(const g of groups){assert.deepEqual(g.rounds,[]);assert.deepEqual(g.rejected,[1])}
 }
})
