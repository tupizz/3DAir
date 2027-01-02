// A TileStore load stays pending until the last write has been submitted.
// Its normal cancellation signal also removes partially written buffers.
export class Transfers{
 constructor(core){
  this.core=core
  this.jobs=new Set()
 }
 get pending(){return this.jobs.size}
 add(source,priority,signal){
  return new Promise((resolve,reject)=>{
   const {size,alignment=4}=source
   const job={size,priority,alignment,source,finish,abort}
   const jobs=this.jobs
   function finish(error){
    if(!jobs.delete(job))return
    signal?.removeEventListener('abort',abort)
    if(error){source.release?.();reject(error)}
    else resolve()
   }
   function abort(){finish(new DOMException('Transfer cancelled','AbortError'))}
   jobs.add(job)
   if(signal?.aborted||this.closed)abort()
   else if(!size)finish()
   else signal?.addEventListener('abort',abort,{once:true})
  })
 }
 flush(budget){
  if(!this.pending)return 0
  const tasks=[...this.jobs]
  let sent=0
  this.core.upload(tasks,budget,(index,n)=>{
   const job=tasks[index]
   if(!this.jobs.has(job))return
   try{
    job.source.write(job.source.size-job.size,n)
    job.size-=n
    sent+=n
    if(!job.size)job.finish()
   }catch(error){job.finish(error)}
  })
  return sent
 }
 dispose(){
  this.closed=true
  for(const job of this.jobs)job.abort()
 }
}
