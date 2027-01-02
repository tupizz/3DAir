import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {replay} from '../tools/scenery-replay.mjs'
import {schedule} from '../tools/compare-scenery.mjs'

const archive='/_flight/buildings/tiles/2027-01-01.0/buildings.pmtiles'
const tile='/_flight/terrain/12/10/11.webp'

async function local(t,read){
 const data=replay({read})
 const server=createServer((req,res)=>{
  data.handle(req,res,()=>{res.writeHead(404);res.end()})
 })
 t.after(()=>server.close())
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const get=(path,range)=>fetch('http://127.0.0.1:'+server.address().port+path,{headers:range?{range}:{}})
 return {data,get}
}

test('one external read serves two concurrent hits and the later sealed replay',async t=>{
 let reads=0
 const {data,get}=await local(t,async(url,options)=>{
  reads++
  assert.equal(url,'https://tiles.mapterhorn.com/12/10/11.webp')
  assert.equal(options.redirect,'error')
  return new Response('raster',{headers:{'Content-Type':'image/webp'}})
 })
 const a=await Promise.all([get(tile),get(tile)])
 assert.deepEqual(await Promise.all(a.map(r=>r.text())),['raster','raster'])
 await data.seal()
 assert.equal(await (await get(tile)).text(),'raster')
 assert.equal((await get('/_flight/terrain/12/10/12.webp')).status,503)
 assert.equal(reads,1)
 assert.equal(data.summary().misses,1)
 assert.equal(data.summary().delayMs,12)
 assert.equal(data.summary().responses,1)
 assert.ok(!JSON.stringify(data.summary()).includes('raster'))
})

test('each exact PMTiles range keeps its own bytes and cache semantics',async t=>{
 const seen=[]
 const {data,get}=await local(t,async(url,{headers:{range}})=>{
  seen.push(range)
  const span=range.slice(6)
  return new Response(range==='bytes=4-5'?'cd':'ab',{status:206,headers:{
   'Content-Range':'bytes '+span+'/90','Content-Type':'application/octet-stream',ETag:'"a2"'}})
 })
 for(const [range,body] of [['bytes=2-3','ab'],['bytes=4-5','cd']]){
  const response=await get(archive,range)
  assert.equal(await response.text(),body)
  assert.equal(response.status,206)
  assert.equal(response.headers.get('content-range'),'bytes '+range.slice(6)+'/90')
  assert.equal(response.headers.get('etag'),'"a2"')
  assert.match(response.headers.get('cache-control'),/must-revalidate/)
 }
 await data.seal()
 assert.equal(await (await get(archive,'bytes=4-5')).text(),'cd')
 assert.deepEqual(seen,['bytes=2-3','bytes=4-5'])
 assert.equal(data.summary().responses,2)
})

test('only the named open layers can populate a comparison',async t=>{
 let reads=0
 const {data,get}=await local(t,async()=>{reads++})
 for(const [path,range] of [
  ['/_flight/other/12/10/11.webp'],[tile+'?unexpected=true'],[tile,'bytes=0-1'],[archive],
  [archive,'bytes=0-123456789'],['/_flight/buildings/tiles/invalid/file'],
  ['/_flight/canopy/api/canopy?x=20000&y=0']
 ])assert.equal((await get(path,range)).status,400)
 assert.equal(reads,0)
 assert.equal(data.summary().responses,0)
 assert.throws(()=>schedule(['--fixed','--cesium']))
 assert.equal(schedule(['--fixed']).length,3)
})

test('malformed and truncated ranges never become usable responses',async t=>{
 let reads=0
 const {data,get}=await local(t,async()=>{
  reads++
  return new Response('x',{status:206,headers:{'Content-Range':'bytes 1-2/180'}})
 })
 assert.equal((await get(archive,'bytes=1-2')).status,503)
 assert.equal((await get(archive,'bytes=4-5')).status,503)
 assert.equal(reads,2)
 assert.equal(data.summary().responses,0)
})
