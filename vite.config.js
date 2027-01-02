import {defineConfig, loadEnv} from 'vite'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {viteStaticCopy} from 'vite-plugin-static-copy'
import {trafficPlugin} from './server/traffic.mjs'
import {flightRefresh} from './server/flight-refresh.mjs'
// A root license.html appears on GitHub as a second, raw HTML license.
// Keep the two existing viewer URLs and their query strings unchanged.
const creditsPage='aircraft-credits.html'
function licensePage(){
 return {
  name:'3dair-license-page',
  enforce:'post',
  configureServer(server){
   server.middlewares.use((request,_response,next)=>{
    if(request.url)request.url=request.url.replace(/^\/license(?:\.html)?(?=$|\?)/,'/'+creditsPage)
    next()
   })
  },
  generateBundle:{
   order:'post',
   handler(_options,bundle){
    const page=bundle[creditsPage]
    if(page?.type!=='asset')this.error('Missing aircraft credits page')
    this.emitFile({type:'asset',fileName:'license.html',source:page.source})
    delete bundle[creditsPage]
   }
  }
 }
}
function installedModels(){
 return ['models','fleet/a'].flatMap(dir=>{
  const folder='public/'+dir
  return existsSync(folder)?readdirSync(folder).filter(name=>/^[\w-]+\.gl(b|tf)$/.test(name)).map(name=>dir+'/'+name):[]
 })
}
// Keep the experiment out of ordinary builds, even after a local test.
const webgpu=process.env.AIR_WEBGPU==='1'
function sceneryModule(){
 const file='.local/scenery-engine.wasm'
 return {name:'scenery-module',
  configureServer(server){
   server.middlewares.use('/scenery-engine.wasm',(_req,res)=>{
    res.setHeader('Content-Type','application/wasm')
    res.end(readFileSync(file))
   })
  },
  generateBundle(){
   this.emitFile({type:'asset',fileName:'scenery-engine.wasm',source:readFileSync(file)})
  }
 }
}
export default defineConfig(({mode})=>({
 define:{__WEBGPU_SCENERY__:JSON.stringify(webgpu),'import.meta.env.AIRCRAFT_FILES':JSON.stringify(installedModels())},
 // The Earth worker starts on demand. Discover its imports at dev-server
 // startup so Vite does not restart the first Open Scenery flight.
 optimizeDeps:{include:['@mapbox/vector-tile','egm96-universal','pbf','pmtiles']},
 plugins:[webgpu&&sceneryModule(),flightRefresh(),licensePage(),trafficPlugin(loadEnv(mode,process.cwd(),['CESIUM_ION_TOKEN','CESIUM_PREVIEW','ADSB_LOL_KEY','ADSB_LOL_PLAN','MODEL_REQUESTS_DB'])),viteStaticCopy({targets:['Cesium.js','Assets','Widgets','Workers','ThirdParty'].map(name=>({src:'node_modules/cesium/Build/Cesium/'+name,dest:'cesium',rename:{stripBase:4}}))})],
 server:{fs:{deny:['.env','.env.*','**/.git/**','**/.local/**','**/assets/**','**/*.blend*','**/*.fbx','**/*.obj','**/.dev.vars*','**/*.gguf','**/*.pem','**/*.key']},watch:{ignored:['**/.local/**','**/assets/**']}},
 build:{chunkSizeWarningLimit:3200,rolldownOptions:{input:{index:'index.html',fleet:'fleet.html',requests:'requests.html',evaluation:'evaluation.html',license:creditsPage}}}
}))
