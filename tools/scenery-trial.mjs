// Optional fork-only experiment. The normal build does not need Rust.
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'

const args=process.argv.slice(2)
const [city='manhattan',resolution='1080p',label='compare']=args.filter(a=>!a.startsWith('--'))
const rounds=Number(args.find(a=>a.startsWith('--pairs='))?.split('=')[1]??3)
const all=args.includes('--matrix')
const resume=args.includes('--resume')
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
const verify=args.includes('--verify-mesh')
const mode=args.includes('--entry')||verify?['--entry']:[]
const out=process.env.RUNS||'.local/qa/scenery'
if(!['manhattan','newark','colorado'].includes(city)||!['1080p','4k'].includes(resolution)||
 !/^[\w-]+$/.test(label)||![1,2,3].includes(rounds))throw Error('Check trial arguments')
const root=resolve('.local/mesh')
const wasm=resolve(root,'building-mesh.wasm')
mkdirSync(root,{recursive:true})
const rustup=process.env.RUSTUP||'rustup'
const compiler=['run','1.100.1','rustc']
const settings=['--edition','2024','--target','wasm32-unknown-unknown','--crate-type','cdylib',
 '-C','panic=abort','-C','opt-level=3','-C','lto=fat','-C','strip=symbols']
execFileSync(rustup,[...compiler,'--version'],{stdio:'inherit'})
execFileSync(rustup,[...compiler,...settings,'tools/building-mesh.rs','-o',wasm],{stdio:'inherit'})
console.log('Wasm SHA-256',createHash('sha256').update(readFileSync(wasm)).digest('hex'))
const env={...process.env,MESH_WASM:wasm}
const run=(...command)=>execFileSync(process.execPath,command,{stdio:'inherit',env})
run('--test','tools/scenery-mesh.test.mjs')
if(args.includes('--check'))process.exit(0)
function median(values){
 const sorted=values.toSorted((a,b)=>a-b),n=sorted.length
 return (sorted[Math.floor(n/2)]+sorted[Math.floor((n-1)/2)])/2
}
const rows=[]
for(const place of all?['manhattan','newark','colorado']:[city]){
 for(const res of all?['1080p','4k']:[resolution]){
  for(const hidden of all?[false,true]:[args.includes('--hidden')]){
   for(let i=1;i<=(verify?1:rounds);i++){
    const order=verify?['verify']:i%2?['js','rust']:['rust','js']
    for(const variant of order){
     const name=[label,i,variant].join('-')
     const file=resolve(out,[name,place,res,hidden?'off':'on','1.json'].join('-'))
     const found=existsSync(file)
     if(found&&!resume)throw Error('Choose a fresh trial label or use --resume')
     const flags=variant==='js'?[]:variant==='verify'?['--verify-mesh']:['--wasm']
     if(!found){
      if(Number(process.env.STOP_AT)-Date.now()<(mode.length?70000:100000)){
       console.log('Time limit approaching. Run the same comparison with --resume to continue.')
       process.exit(20)
      }
      run('tools/scenery-bench.mjs',place,res,name,'--profile',...flags,...mode,...(hidden?['--hidden']:[]))
     }
     const r=JSON.parse(readFileSync(file))
     const {entry,turn,return:back,play}=r.phases
     if(r.revision!==revision||r.city!==place||r.globe===hidden||!r.profile||r.trial!==(variant==='js'?false:variant)||
      Boolean(play)===Boolean(mode.length)||!r.complete||r.errors||r.unexpected||!entry.detail95||
      Object.values(r.phases).some(p=>p.failed||p.glError||p.lost||p.net.errors))throw Error('Check '+file)
     const setup=r.mesh?.setup??0
     const active=r.profileTimes.total.active
     const row={place,res,hidden,i,variant,arrival:entry.arrival,detail:entry.detail95,settled:entry.settled,
      setup,build:(active.buildings??0)+setup,sceneryBytes:entry.net.bytes,moduleBytes:r.mesh?.bytes??0,missing:entry.net.missing,
      turn:turn?.settled,back:back?.settled,p95:play?.frame95}
     if(verify)console.log('Reference comparison',r.mesh)
     rows.push(row)
    }
   }
   if(!verify)for(const key of ['settled','build']){
    const stats=['js','rust'].map(variant=>median(rows.filter(r=>r.place===place&&r.hidden===hidden&&r.res===res&&r.variant===variant).map(r=>r[key])))
    console.log(place,res,hidden?'hidden':'visible',key,'JS / Rust (ms)',...stats)
   }
  }
 }
}
console.table(rows)
