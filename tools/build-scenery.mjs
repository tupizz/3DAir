// SPDX-License-Identifier: GPL-3.0-only
// Optional client experiment. A normal install and build never run Rust.
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const release='1.100.1'
const source='tools/webgpu/scenery.rs'
export const artifact='.local/scenery-engine.wasm'

export function compile(){
 const rustc=args=>execFileSync('rustup',['run',release,'rustc',...args],{encoding:'utf8'})
 if(!rustc(['-V']).startsWith('rustc '+release+' '))throw Error('Unexpected Rust compiler')
 mkdirSync('.local',{recursive:true})
 rustc(['--edition','2024','--target','wasm32-unknown-unknown','--crate-type','cdylib',
  '-C','panic=abort','-C','opt-level=3','-C','lto=fat','-C','strip=symbols',source,'-o',artifact])
 const module=readFileSync(artifact)
 if(!WebAssembly.validate(module))throw Error('Invalid scenery module')
 console.log('Built',artifact,module.byteLength,'bytes from',source)
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))compile()
