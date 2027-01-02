// Diagnostics only. Resolve timestamps on the queue and read them back
// without waiting for completion in the flight animation loop. A texture
// uses one read for all its passes, with a timestamp pair for each level.
export class PassTimes{
 constructor(device,stats){
  this.device=device
  this.stats=stats
  this.slots=[]
  stats.passes=[]
  stats.missedQueries=0
 }
 begin(name,count=1){
  if(!count)return
  const {device,stats,slots}=this
  let slot=slots.find(s=>!s.pending&&s.querySet.count>=count*2)
  if(!slot){
   if(slots.length===64){stats.missedQueries+=count;return}
   const querySet=device.createQuerySet({type:'timestamp',count:2*count})
   const size=count*16
   const result=device.createBuffer({size,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
   const read=device.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
   slots.push(slot={querySet,result,read})
  }
  slot.pending=true
  slot.count=count
  slot.name=name
  slot.at=performance.now()
  return this.level(slot,0)
 }
 level(writes,index){
  if(!writes)return
  return {querySet:writes.querySet,beginningOfPassWriteIndex:2*index,endOfPassWriteIndex:2*index+1}
 }
 end(encoder,writes){
  if(!writes)return
  const slot=this.slots.find(s=>s.querySet===writes.querySet)
  slot.end=performance.now()
  encoder.resolveQuerySet(slot.querySet,0,2*slot.count,slot.result,0)
  encoder.copyBufferToBuffer(slot.result,0,slot.read,0,16*slot.count)
  slot.encoder=encoder
 }
 submitted(encoder){
  for(const slot of this.slots){
   if(slot.encoder!==encoder)continue
   slot.encoder=null
   const {read,name,at,end,count}=slot
   read.mapAsync(GPUMapMode.READ).then(()=>{
    const times=new BigUint64Array(read.getMappedRange())
    for(let i=0;i<2*count;i+=2){
     const duration=times[i+1]-times[i]
     if(duration<0n)this.stats.missedQueries++
     else this.stats.passes.push([at,end,Number(duration)/1e6,name])
    }
    read.unmap()
   }).catch(()=>{this.stats.missedQueries+=count}).finally(()=>{slot.pending=false})
  }
 }
 dispose(){
  for(const {read,result,querySet} of this.slots){
   read.destroy();result.destroy();querySet.destroy()
  }
  this.slots.length=0
 }
}
