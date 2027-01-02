import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EarthService} from '../src/earth/service.js'
import {OpenSurface} from '../src/earth/open.js'
import {meshGrid} from '../src/earth/topography.js'
import {localFrame,viewInSpace} from '../src/earth/geodesy.js'
import {PerspectiveCamera} from 'three'

test('canceled work cannot replace a new flight and transferred images close once',async()=>{
 const sent=[]
 const mock={postMessage:x=>sent.push(x),terminate(){}}
 const service=new EarthService(()=>mock)
 const controller=new AbortController()
 const terrain=service.request('ground',{x:4,y:3,z:3},controller.signal)
 controller.abort()
 await assert.rejects(terrain)
 assert.equal(sent[1].cancel,sent[0].id)
 let disposed=0
 mock.onmessage({data:{id:sent[0].id,result:{image:{close(){disposed++}}}}})
 assert.equal(disposed,1)
 const heights=service.sample([{lat:0,lon:1}])
 mock.onmessage({data:{id:sent[2].id,result:[12]}})
 assert.deepEqual(await heights,[12])
 const next=service.sample([])
 service.dispose()
 await assert.rejects(next)
})

const turn=()=>new Promise(resolve=>setImmediate(resolve))
test('a globe-only request never loads the flight view and a closed globe stops scheduling',async()=>{
 const center={lat:40.71,lon:-74.15}
 const frame=localFrame(center,550)
 const camera=new PerspectiveCamera(33,16/9,.5,55000)
 camera.lookAt(0,-.2,1)
 const globe=new PerspectiveCamera(120,1,.5,4500)
 globe.position.set(0,100,0)
 globe.up.set(0,0,-1);globe.lookAt(0,0,0)
 const view=viewInSpace(camera,frame),inset=viewInSpace(globe,frame)
 let requests=0,images=0,closed=0
 const service={request:async kind=>{
  requests++
  if(kind==='buildings'||kind==='canopy')return {count:0}
  images++
  return {image:{width:256,height:256,close:()=>closed++},source:'usgs',crop:[0,0,1],
   positions:new Float32Array(9),indices:new Uint16Array(3),uv:new Float32Array(6),center:frame.center}
 }}
 const surface=new OpenSurface(service)
 const args={frame,ground:0,agl:550,height:720,budget:1e9,progress:1,now:0,radius:1100}
 surface.update({...args,inset})
 await turn()
 surface.update({...args,inset})
 assert.equal(surface.selection.length,0)
 assert.ok(surface.globe.length>0)
 const count=requests
 surface.update({...args,view,inset,hold:true})
 await turn()
 assert.equal(requests,count)
 surface.update({...args,view})
 await turn()
 surface.update({...args,view})
 assert.equal(surface.globe.length,0)
 assert.ok(surface.selection.length>0)
 assert.ok(requests>count)
 assert.ok(surface.memoryBytes>0)
 surface.dispose()
 assert.equal(closed,images)
 assert.equal(surface.memoryBytes,0)
})

test('tree coverage has a separate visible budget and cannot block a usable terrain fallback',async()=>{
 const center={lat:40.768,lon:-73.976},frame=localFrame(center,200)
 const c=new PerspectiveCamera(34,16/9,.5,50000)
 c.lookAt(0,-.33,-1)
 const view=viewInSpace(c,frame)
 const requests=[]
 const service={request:async(kind,tile)=>{
  if(kind==='canopy'){requests.push(tile);throw Error('Unavailable')}
  if(kind==='buildings')return {count:0}
  return {image:{width:256,height:256,close(){}},source:'usgs',crop:[0,0,1],
   positions:new Float32Array(9),indices:new Uint16Array(3),uv:new Float32Array(6),center:frame.center}
 }}
 const surface=new OpenSurface(service)
 const options={frame,view,ground:0,agl:200,height:720,budget:1e9,progress:1,now:0}
 surface.update({...options,hold:true})
 await turn()
 assert.equal(requests.length,0)
 surface.update(options)
 await turn()
 surface.update(options)
 assert.ok(requests.length>0&&requests.length<=12)
 assert.ok(requests.every(tile=>tile.z===14))
 assert.ok(surface.selection.length>0&&surface.settled)
 assert.equal(surface.qualityStats.crowns,0)
 assert.ok(surface.failed>0)
 surface.dispose()
})

test('an unavailable distant terrain tile does not remove a nearby stand during travel',async()=>{
 const frame=localFrame({lat:40.71,lon:-74.15},180)
 const camera=new PerspectiveCamera(33,16/9,.5,55000)
 camera.lookAt(0,-.2,1)
 const view=viewInSpace(camera,frame)
 const service={request:async(kind,t)=>{
  if(kind==='buildings')return {count:0}
  if(kind==='canopy')return {count:1,matrices:new Float32Array(frame.toEarth.elements),
   colors:new Uint8Array([100,130,52]),transform:frame.toEarth.toArray()}
  if(t.z<=12)throw Error('Distant data missing')
  return {image:{width:256,height:256,close(){}},source:'usgs',crop:[0,0,1],
   positions:new Float32Array(9),indices:new Uint16Array(3),uv:new Float32Array(6),center:frame.center}
 }}
 const surface=new OpenSurface(service)
 const args={frame,view,ground:0,agl:180,height:720,budget:1e9,progress:1,now:0}
 surface.update(args)
 await turn()
 surface.update(args)
 assert.ok(surface.failed>0)
 assert.equal(surface.covered,false)
 assert.ok(surface.qualityStats.crowns>0)
 surface.dispose()
})

test('a long turn outside high resolution imagery reuses resident building and canopy data',async()=>{
 const frame=localFrame({lat:-22.9,lon:-43.2},550)
 const camera=new PerspectiveCamera(33,16/9,.5,24000)
 const vector={buildings:0,canopy:0}
 const service={request:async kind=>{
  if(kind!=='ground'){vector[kind]++;return {count:0}}
  return {image:{width:256,height:256,close(){}},source:'mapterhorn',crop:[0,0,1],
   positions:new Float32Array(9),indices:new Uint16Array(3),uv:new Float32Array(6),center:frame.center}
 }}
 const surface=new OpenSurface(service)
 const face=async(dir,frames)=>{
  camera.lookAt(0,-.24,dir)
  const view=viewInSpace(camera,frame)
  for(let i=0;i<frames;i++){
   surface.update({frame,view,ground:0,agl:550,height:720,budget:1e9,progress:1,now:i*20})
   await turn()
  }
 }
 await face(-1,2)
 assert.ok(vector.buildings&&vector.canopy)
 await face(1,145)
 const previous={...vector}
 await face(-1,2)
 assert.deepEqual(vector,previous)
 surface.dispose()
})

test('the flight lens spends municipal resolution on the near field and keeps fine airport markings',()=>{
 const surface=new OpenSurface({})
 const setup=(lat,lon,altitude,bearing,angle)=>{
  const camera=new PerspectiveCamera(33,16/9,.5,110000)
  const rad=Math.PI/180
  camera.lookAt(Math.sin(bearing*rad),-Math.tan(angle*rad),-Math.cos(bearing*rad))
  const view=viewInSpace(camera,localFrame({lat,lon},altitude))
  return surface.plan(view,810,0,altitude,0,460).detail.filter(tile=>tile.z>13)
 }
 const city=setup(-22.919,-43.177,550,207,14)
 // Bound the number of dynamic requests in an oblique, 1.2 MP view.
 assert.ok(city.length>0&&city.length<=60,city.length+' city windows')
 const runway=setup(-22.925,-43.162,245,8,15)
 assert.ok(runway.some(tile=>tile.z===16))
 assert.ok(runway.every(tile=>tile.z<=16))
 surface.dispose()
})

test('when the first image level and its detail are missing, share a lower parent, then sharpen on a later visit',async()=>{
 const frame=localFrame({lat:39.4,lon:-106.1},9700)
 const camera=new PerspectiveCamera(33,16/9,.5,160000)
 camera.lookAt(0,-1,.01)
 const view=viewInSpace(camera,frame)
 const args={frame,view,ground:3000,agl:6700,height:720,budget:1e9,progress:1,now:0}
 let outage=true
 const reads=[]
 const surface=new OpenSurface({request:async(kind,t)=>{
  assert.equal(kind,'ground')
  reads.push([t.z,t.x,t.y].join('/'))
  if(outage&&t.z>=11)throw Error('Missing image')
  return {image:{width:512,height:512,close(){}},source:'mapterhorn',crop:[0,0,1],
   positions:new Float32Array(9),indices:new Uint16Array(3),uv:new Float32Array(6),center:frame.center}
 }})
 for(let i=0;i<5;i++){
  surface.update(args)
  await turn()
 }
 assert.ok(surface.covered&&surface.settled)
 assert.ok(surface.failed>0)
 assert.ok(surface.selection.length&&surface.selection.every(t=>t.z===10))
 assert.equal(new Set(reads).size,reads.length,'shared parents and failures must not multiply')
 outage=false
 const count=reads.length
 surface.update({...args,hold:true,now:16000})
 await turn()
 assert.equal(reads.length,count,'a held orbit does not recover on the network')
 for(let i=0;i<3;i++){
  surface.update({...args,now:17000})
  assert.ok(surface.covered,'keep the old parent while the new image is in flight')
  await turn()
 }
 assert.ok(surface.settled&&surface.selection.every(t=>t.z>=13))
 assert.equal(surface.failed,0)
 surface.dispose()
})

test('full tiles share one layout per resolution and surface until its last draw is retired',async()=>{
 const service={request:async (kind,tile)=>({
  ...meshGrid(tile,tile.z===14?48:20,()=>tile.x,()=>0,{shared:true}),
  image:{width:256,height:256,close(){}}
 })}
 const surface=new OpenSurface(service),other=new OpenSurface(service)
 const [a,b,c,d]=[1,2,3,4].map(x=>({x,y:8000,z:x===4?16:14}))
 const {land}=surface
 land.request([a,b,c,d])
 other.land.request([a])
 await turn()
 const [first,second,hidden,distant]=[a,b,c,d].map(t=>land.get(t).mesh.geometry)
 const separate=other.land.get(a).mesh.geometry
 for(const g of [second,hidden]){
  assert.ok(g.attributes.uv===first.attributes.uv)
  assert.ok(g.index===first.index)
  assert.notEqual(g.attributes.position,first.attributes.position)
  assert.notEqual(g.attributes.slope,first.attributes.slope)
 }
 for(const g of [separate,distant]){
  assert.notEqual(g.attributes.uv,first.attributes.uv)
  assert.notEqual(g.index,first.index)
 }
 const full=meshGrid(a,48,()=>a.x,()=>0)
 const uv=first.attributes.uv,index=first.index
 assert.deepEqual(uv.array,full.uv)
 assert.deepEqual(index.array,full.indices)
 const bytes=2*(uv.array.byteLength+index.array.byteLength)
 assert.equal(surface.memoryBytes-land.get(d).bytes-2*(distant.attributes.uv.array.byteLength+distant.index.array.byteLength),
  3*other.memoryBytes-2*bytes)
 other.dispose()
 assert.equal(other.memoryBytes,0)
 // Like WebGLGeometries, release only attributes still attached at disposal.
 const released=[]
 function draw(g){
  g.attributes.position.onUploadCallback()
  const remove=()=>{
   released.push(g.index,g.attributes.uv)
   g.removeEventListener('dispose',remove)
  }
  g.addEventListener('dispose',remove)
 }
 draw(first)
 draw(second)
 land.trim(0,new Set([b,c,d]))
 assert.ok(!released.includes(index)&&!released.includes(uv))
 land.trim(0,new Set([c,d]))
 assert.ok(released.includes(index)&&released.includes(uv))
 assert.equal(hidden.index,index)
 assert.equal(hidden.attributes.uv,uv)
 draw(hidden)
 surface.releaseGraphics()
 assert.equal(hidden.index,index)
 assert.equal(hidden.attributes.uv,uv)
 land.request([a,c,d])
 await turn()
 const restored=land.get(a).mesh.geometry
 assert.equal(restored.index,index)
 draw(restored)
 released.length=0
 land.trim(0,new Set([c,d]))
 assert.deepEqual(released,[index,uv])
 surface.dispose()
 assert.equal(surface.memoryBytes,0)
})

test('a canceled ground response leaves no layout, even before the first draw',async()=>{
 let closed=0
 const surface=new OpenSurface({request:async (kind,tile)=>({
  ...meshGrid(tile,20,()=>0,()=>0,{shared:true}),
  image:{width:256,height:256,close(){closed++}}
 })})
 surface.land.request([{x:1,y:2,z:16}])
 surface.suspend()
 await turn()
 assert.equal(closed,1)
 assert.equal(surface.memoryBytes,0)
 surface.dispose()
})
