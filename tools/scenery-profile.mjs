// All intervals are [start,end) in milliseconds relative to navigation.
// Each lane is a union, not a sum of concurrent requests. The wall clock
// shows overlap explicitly and keeps main-thread work in separate lanes.
export function splitTime(spans,start,end){
 const events=[]
 for(const [lane,a,b] of spans){
  const from=Math.max(a,start),to=Math.min(b,end)
  if(from<to)events.push([from,lane,1],[to,lane,-1])
 }
 const wall={overlap:0,network:0,compute:0,delivery:0,main:0,queue:0,other:0}
 const active={},live=new Map()
 let last=start
 const any=(...lanes)=>lanes.some(k=>live.has(k))
 for(const [at,lane,delta] of events.sort((a,b)=>a[0]-b[0])){
  if(at>last){
   for(const key of live.keys())active[key]=(active[key]??0)+at-last
   const compute=any('buildings','terrain','canopy','decode','cargo','wasm')
   const bucket=live.has('network')?(compute?'overlap':'network'):compute?'compute':
    any('delivery','dispatch')?'delivery':any('draw','upload','shader','selection')?'main':
    live.has('queue')?'queue':'other'
   wall[bucket]+=at-last
   last=at
  }
  const n=(live.get(lane)??0)+delta
  if(n)live.set(lane,n)
  else live.delete(lane)
 }
 wall.other+=end-last
 return {active,wall}
}

// Run only inside the diagnostic build of the Earth worker. Keep network
// names and bodies in the browser. Resource Timing ends when bytes arrive,
// even when the worker is busy with another job at that instant.
function workerProbe(Layer,Feature){
 const clock=()=>performance.now(),spans=[],jobs=[]
 const vector=[]
 let parsing=0
 // VectorTile reads properties and geometry lazily, during extrusion.
 // Accumulate per cell instead of emitting a trace row per vertex.
 for(const [type,key] of [[Layer,'feature'],[Feature,'loadGeometry']]){
  const read=type.prototype[key]
  type.prototype[key]=function(...args){
   const start=clock()
   try{return read.apply(this,args)}finally{parsing+=clock()-start}
  }
 }
 const add=(kind,start)=>spans.push([kind,start,clock()])
 const time=(kind,fn)=>function(...args){
  const start=clock()
  try{return fn.apply(this,args)}finally{
   add(kind,start)
   if(kind==='buildings'){
    vector.push([start,parsing])
    parsing=0
   }
  }
 }
 const wait=(kind,fn)=>async function(...args){
  const start=clock()
  try{return await fn.apply(this,args)}finally{add(kind,start)}
 }
 const incoming=new Map()
 self.addEventListener('message',({data})=>{
  if(data.id)incoming.set(data.id,[data.id,data.kind,clock()])
 })
 const post=self.postMessage.bind(self)
 self.postMessage=(data,transfers)=>{
  if(data.id){
   const job=incoming.get(data.id)
   incoming.delete(data.id)
   data.sent=performance.timeOrigin+clock()
   jobs.push([...job,clock(),data.result?.count??0,!!data.error])
  }
  return post(data,transfers)
 }
 self.createImageBitmap=wait('decode',self.createImageBitmap)
 const arrayBuffer=Response.prototype.arrayBuffer
 const inflate=wait('decode',arrayBuffer)
 Response.prototype.arrayBuffer=function(){
  return (this.url?arrayBuffer:inflate).call(this)
 }
 if(self.VideoFrame)VideoFrame.prototype.copyTo=wait('decode',VideoFrame.prototype.copyTo)
 performance.setResourceTimingBufferSize(10000)
 self.sceneryTrace=()=>{
  const reads=[]
  for(const e of performance.getEntriesByType('resource')){
   const {hostname:h,pathname:p}=new URL(e.name)
   if(p==='/building-mesh.wasm')continue
   const kind=h.startsWith('overturemaps-')?'buildings':p==='/api/canopy'?'canopy':
    h==='tiles.mapterhorn.com'&&!p.startsWith('/imagery/')?'heights':
    p.startsWith('/data/shore/')?'coast':'imagery'
   reads.push(['network',e.startTime,e.responseEnd,kind])
  }
  return {origin:performance.timeOrigin,jobs,vector,spans:[...spans,...reads]}
 }
 return {time,wait}
}

// Check every substitution. A refactor should break the probe loudly
// rather than quietly moving work into the wrong timing category.
export function replaceOnce(source,anchor,value){
 if(source.split(anchor).length!==2)throw Error('Check scenery probe anchor: '+anchor)
 return source.replace(anchor,()=>value)
}

export function profileWorker(){
 return {name:'profile-earth-worker',enforce:'pre',transform(source,id){
  if(!id.endsWith('/src/earth/earth-worker.js'))return
  const instrument=(name,kind,async=false)=>{
   const anchor=name+'('
   source=replaceOnce(source,anchor,`probe.${async?'wait':'time'}('${kind}',${name})(`)
  }
  instrument('extrude','buildings')
  instrument('canopies','canopy')
  instrument('meshGrid','terrain')
  instrument('loadCargo','cargo',true)
  return `import {VectorTileLayer,VectorTileFeature} from '@mapbox/vector-tile'
   const probe=(${workerProbe.toString()})(VectorTileLayer,VectorTileFeature)\n`+source
 }}
}
