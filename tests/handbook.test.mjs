import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {check} from '../tools/community/check-pr.mjs'
import {publicFile} from '../tools/community/public-files.mjs'

const template=readFileSync('.github/PULL_REQUEST_TEMPLATE.md','utf8')
function form(indices){
 let n=0
 return template.replaceAll('- [ ]',()=>indices.includes(++n)?'- [x]':'- [ ]')
}
const ordinary={body:form([1,2,3,5]),changed_files:1}
const change={body:form([1,2,4,6]),changed_files:1}
const code=[{filename:'src/main.js',status:'modified'}]
const docs={filename:'AGENTS.md',status:'modified',patch:'+New approach and evidence\n+| 2026-12-31 | Decision | Link |'}

test('handbook acknowledgment and mutually exclusive statements are required',()=>{
 assert.deepEqual(check(ordinary,code),[])
 assert.ok(check({body:template,changed_files:1},code).length)
 for(const indices of [[2,3,5],[1,3,5],[1,2,3,4,5],[1,2,4,5,6],[1,2,5],[1,2,3]]){
  assert.ok(check({...ordinary,body:form(indices)},code).length)
 }
 assert.ok(check({...ordinary,body:'<!--\n'+ordinary.body+'\n-->'},code).length)
 assert.ok(check({...ordinary,changed_files:2},code).length)
})
test('new strategies require the changed section and dated history',()=>{
 assert.ok(check(change,code).length)
 assert.ok(check(change,[{...docs,patch:'+No date here'}]).length)
 assert.deepEqual(check(change,[docs]),[])
 assert.ok(check(ordinary,[{filename:'.github/workflows/contribution.yml'}]).length)
 assert.ok(check(ordinary,[{filename:'AGENTS.md',status:'removed'}]).length)
})
test('the public export accepts only the reviewed README images and website pages',()=>{
 for(const path of ['docs/delta-new-york.jpg','docs/experimental.svg','docs/exterior.png','docs/BLENDER-TERMS.md','aircraft-credits.html']){
  assert.ok(publicFile(path),path)
 }
 for(const path of ['docs/private.jpg','docs/other.svg','aircraft-credits-backup.html','license.html','BLENDER-LICENSE.md']){
  assert.equal(publicFile(path),false,path)
 }
})
test('only the two share images and the public discovery files are allowed',()=>{
 for(const name of ['share/delta-manhattan.jpg','share/delta-manhattan-x.jpg','sitemap.xml','robots.txt']){
  assert.ok(publicFile('public/'+name),name)
 }
 for(const name of ['share/draft.jpg','share/delta-manhattan.png','share/../draft.jpg','sitemap-private.xml','report.txt']){
  assert.equal(publicFile('public/'+name),false,name)
 }
})
test('only the source of the optional scenery module may accompany its build tool',()=>{
 assert.ok(publicFile('tools/webgpu/scenery.rs'))
 for(const path of ['tools/webgpu/private.rs','src/webgpu/scenery.rs','tools/webgpu/scenery.wasm',
  'public/scenery-engine.wasm','.local/scenery-engine.wasm','tools/webgpu/../scenery.rs']){
  assert.equal(publicFile(path),false,path)
 }
})
test('private library paths, archives, authoring formats and local files are excluded',()=>{
 for(const path of ['.env.local','file.blend','docs/surprise.blend1','assets/source/test.blend',
 'public/fleet/a/122.gltf','public/models/test.blend','public/models/scene.blend.glb',
 'assets/materials/marks/branding.svg','public/paint/brand.webp','public/data/airlines.json/../a',
 'public/data/backup.json','src/key.pem','inputs.zip','.local/db.sqlite','tools/llama-review.sh']){
  assert.equal(publicFile(path),false,path)
  assert.ok(check(ordinary,[{filename:path}]).length)
 }
 for(const path of ['public/models/a320.glb','public/fleet/a/0111222233334444.gltf','public/paint/a320/DAL.webp','src/landing-gear-index.json','tools/landing-gear-spec.json'])assert.ok(publicFile(path),path)
 assert.ok(publicFile('assets/library.lock.json'))
 assert.ok(publicFile('public/models/GPL-3.0.txt'))
})
