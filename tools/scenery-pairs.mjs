// Within each round, use the same WebGPU visit against both controls.
// A single round is descriptive. The two contrasts are not independent.
const stages=['entry','turn','return']

function sameVisit(a,b){
 return stages.every(k=>{
  const x=a.phases[k],y=b.phases[k]
  return x.selection&&x.selection===y.selection&&x.activity.main===y.activity.main&&
   Math.abs((x.camera.a-y.camera.a+540)%360-180)<.05&&
   Math.abs(x.camera.e-y.camera.e)<.05&&Math.abs(x.camera.z-y.camera.z)<.001
 })
}
const metrics={
 terrain95:p=>p.turn.terrain95,
 turnFrame95:p=>p.turn.frame95,
 backFrame95:p=>p.return.frame95,
 excess:p=>p.turn.long.reduce((sum,x)=>sum+x-50,0),
 peakScene:p=>p.turn.peakScene&&p.return.peakScene?Math.max(p.turn.peakScene,p.return.peakScene):null,
 again:p=>p.return.activity.again,
 repeatBytes:p=>p.return.net.unavailable?null:p.return.net.repeatBytes
}

function describe(differences){
 const n=differences.length
 if(!n||differences.some(x=>!Number.isFinite(x)))return null
 const mean=differences.reduce((a,b)=>a+b,0)/n
 let interval95=null
 if(n>1){
  // Two-sided Student t, one fewer degree of freedom than rounds.
  const t=[null,null,12.7062,4.3027,3.1824,2.7764,2.5706,2.4469,2.3646,2.3060,2.2622][n]
  const sum=differences.reduce((s,v)=>s+(v-mean)**2,0)
  const half=t*Math.sqrt(sum/((n-1)*n))
  interval95=[mean-half,mean+half]
 }
 return {differences,mean,interval95}
}

export function paired(results){
 const sets=new Map()
 for(const flight of results){
  const {city,resolution,globe,round,variant}=flight
  if(variant==='cesium')continue
  const key=[city,resolution,globe].join('/')
  if(!sets.has(key))sets.set(key,{city,resolution,globe,visits:new Map()})
  const {visits}=sets.get(key)
  if(!visits.has(round))visits.set(round,[])
  visits.get(round).push(flight)
 }
 return Array.from(sets.values(),({visits,...group})=>{
  const rounds=[],rejected=[],pairs=[]
  for(const [round,list] of visits){
   const by=Object.fromEntries(list.map(v=>[v.variant,v]))
   if(list.length!==3||!by.open||!by.webgpu||!by.ground||
      !sameVisit(by.open,by.webgpu)||!sameVisit(by.ground,by.webgpu)){
    rejected.push(round)
    continue
   }
   rounds.push(round)
   pairs.push(by)
  }
  const compare=key=>Object.fromEntries(Object.entries(metrics).map(([name,read])=>{
   const diffs=pairs.map(v=>{
    const a=read(v[key].phases),b=read(v.webgpu.phases)
    return Number.isFinite(a)&&Number.isFinite(b)?b-a:null
   })
   return [name,describe(diffs)]
  }))
  return {...group,rounds,rejected,open:compare('open'),ground:compare('ground')}
 })
}
