// SPDX-License-Identifier: GPL-3.0-only
// The public export does not yet admit .rs or .wasm files. Build the
// optional client from the matching, pinned GPL source. Normal npm
// installs and Vite builds do not run this tool or download anything.
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const release='1.100.1'
const revision='1f4cc2a320826225ce71475d63b829f997b52170'
const digest='36f075b1a62f211cd0dc21c97285ea9ca8a24f44aa693f3abbfb0464199354bf'
const source='tools/webgpu/scenery.rs'
export const artifact='.local/scenery-engine.wasm'

async function checkedSource(){
 let bytes
 try{
  bytes=execFileSync('git',['show',revision+':'+source],{stdio:['ignore','pipe','ignore']})
 }catch{
  const response=await fetch('https://raw.githubusercontent.com/tupizz/3DAir/'+revision+'/'+source,
   {signal:AbortSignal.timeout(15000),redirect:'error'})
  if(!response.ok)throw Error('Unable to load the pinned scenery source')
  bytes=new Uint8Array(await response.arrayBuffer())
 }
 if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Scenery source digest mismatch')
 return bytes
}

export async function compile(){
 const bytes=await checkedSource()
 const rustc=args=>execFileSync('rustup',['run',release,'rustc',...args],{encoding:'utf8'})
 if(!rustc(['-V']).startsWith('rustc '+release+' '))throw Error('Unexpected Rust compiler')
 mkdirSync('.local',{recursive:true})
 writeFileSync('.local/scenery.rs',bytes)
 rustc(['--edition','2024','--target','wasm32-unknown-unknown','--crate-type','cdylib',
  '-C','panic=abort','-C','opt-level=3','-C','lto=fat','-C','strip=symbols','.local/scenery.rs','-o',artifact])
 const module=readFileSync(artifact)
 if(!WebAssembly.validate(module))throw Error('Invalid scenery module')
 console.log('Built',artifact,module.byteLength,'bytes from',revision)
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))await compile()
