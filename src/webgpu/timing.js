// Diagnostics only. Resolve timestamps on the queue and read them back
// without waiting for completion in the flight animation loop.
export class PassTimes{
 constructor(device,stats){
  this.device=device
  this.stats=stats
  this.slots=[]
  stats.passes=[]
  stats.missedQueries=0
 }
 begin(name){
  const {device,stats,slots}=this
  let slot=slots.find(s=>!s.pending)
  if(!slot){
   if(slots.length===8){stats.missedQueries++;return}
   const querySet=device.createQuerySet({type:'timestamp',count:2})
   const result=device.createBuffer({size:16,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
   const read=device.createBuffer({size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
   slots.push(slot={querySet,result,read})
  }
  slot.pending=true
  slot.name=name
  slot.at=performance.now()
  return {querySet:slot.querySet,beginningOfPassWriteIndex:0,endOfPassWriteIndex:1}
 }
 end(encoder,writes){
  if(!writes)return
  const slot=this.slots.find(s=>s.querySet===writes.querySet)
  slot.end=performance.now()
  encoder.resolveQuerySet(slot.querySet,0,2,slot.result,0)
  encoder.copyBufferToBuffer(slot.result,0,slot.read,0,16)
  slot.encoded=true
 }
 submitted(){
  for(const slot of this.slots){
   if(!slot.encoded)continue
   slot.encoded=false
   const {read,name,at,end}=slot
   read.mapAsync(GPUMapMode.READ).then(()=>{
    const [start,finish]=new BigUint64Array(read.getMappedRange())
    read.unmap()
    this.stats.passes.push([at,end,Number(finish-start)/1e6,name])
   }).catch(()=>this.stats.missedQueries++).finally(()=>{slot.pending=false})
  }
 }
 dispose(){
  for(const {read,result,querySet} of this.slots){
   read.destroy();result.destroy();querySet.destroy()
  }
  this.slots.length=0
 }
}
