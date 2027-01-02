// Optional, loopback-only comparison. Keep approved open responses in
// memory for this run. There is no tile directory and no online fallback
// once the comparison starts. The production site never loads this code.
import {setTimeout as delay} from 'node:timers/promises'
import {canopyCell,canopyQuery} from '../server/canopy.mjs'

const layers={
 terrain:['tiles.mapterhorn.com',/^\/(?:imagery\/)?\d{1,2}\/\d+\/\d+\.webp$/],
 usgs:['basemap.nationalmap.gov',/^\/arcgis\/rest\/services\/USGSImageryOnly\/MapServer\/tile\/\d+\/\d+\/\d+\?blankTile=false$/],
 nj:['maps.nj.gov',/^\/arcgis\/rest\/services\/Basemap\/Orthos_Natural_2020_NJ_WM\/MapServer\/tile\/\d+\/\d+\/\d+\?blankTile=false$/],
 buildings:['overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com',
  /^\/(?:\?list-type=2&delimiter=%2[Ff]&prefix=tiles%2[Ff]&max-keys=40|tiles\/\d{4}-\d\d-\d\d\.\d+\/buildings\.pmtiles)$/],
 canopy:['',/^\/api\/canopy\?x=\d+&y=\d+$/]
}

// Install only in the Earth worker in this comparison build.
function route(hosts){
 const read=globalThis.fetch.bind(globalThis)
 globalThis.fetch=(url,options)=>{
  if(typeof url==='string'&&url.startsWith('https://')){
   const u=new URL(url)
   if(!Object.hasOwn(hosts,u.hostname)||u.port||u.hash||u.username||u.password)throw Error('Unknown layer')
   return read('/_flight/'+hosts[u.hostname]+u.pathname+u.search,options)
  }
  if(typeof url==='string'&&url.startsWith('/api/canopy?'))return read('/_flight/canopy'+url,options)
  return read(url,options)
 }
}

function identify(url,range){
 const match=/^\/_flight\/([a-z]+)(\/.*)$/.exec(url)
 if(!match||!Object.hasOwn(layers,match[1]))return
 const [,kind,path]=match,[host,rule]=layers[kind]
 if(!rule.test(path))return
 if(kind==='buildings'&&path.endsWith('.pmtiles')){
  const span=/^bytes=(\d+)-(\d+)$/.exec(range)
  if(!span||!Number.isSafeInteger(+span[2])||+span[2]<+span[1]||+span[2]-span[1]>=12*1024*1024)return
 }else if(range)return
 const xy=kind==='canopy'&&canopyQuery(new URLSearchParams(path.split('?')[1]))
 if(kind==='canopy'&&!xy)return
 return {kind,host,path,range,xy}
}

async function fetchLayer({kind,host,path,range,xy},read,canopy){
 if(xy){
  const body=await canopy(...xy)
  if(!body)throw Error('Canopy unavailable')
  return {status:200,body,headers:{'Content-Type':'application/octet-stream'}}
 }
 const response=await read('https://'+host+path,{signal:AbortSignal.timeout(10000),redirect:'error',headers:range?{range}:{}})
 const type=response.headers.get('content-type')||'application/octet-stream'
 if(response.status!==(range?206:200)||response.headers.get('blank-tile')==='true'||
    kind!=='buildings'&&!type.startsWith('image/')){
  await response.body?.cancel()
  throw Error('Layer unavailable')
 }
 const body=Buffer.from(await response.arrayBuffer())
 if(!body.length||body.length>12*1024*1024)throw Error('Unexpected response size')
 const headers={'Content-Type':type}
 if(range){
  const cr=response.headers.get('content-range')
  const [start,end]=range.slice(6).split('-').map(Number)
  if(!cr?.startsWith('bytes '+range.slice(6)+'/')||!/^bytes \d+-\d+\/\d+$/.test(cr)||
     body.length!==end-start+1||+cr.split('/')[1]<=end)throw Error('Unexpected partial response')
  headers['Content-Range']=cr
  headers['Accept-Ranges']='bytes'
  headers['Cache-Control']=response.headers.get('cache-control')||'private, max-age=0, must-revalidate'
  const etag=response.headers.get('etag')
  if(etag&&/^"[a-f0-9-]+"$/.test(etag))headers.ETag=etag
 }
 return {status:response.status,body,headers}
}

export function replay({read=fetch,canopy=canopyCell}={}){
 const cache=new Map(),pending=new Map()
 const counters={delayMs:12,misses:0,errors:0,bytes:0}
 let sealed=false
 const get=(key,resource)=>{
  if(cache.has(key))return cache.get(key)
  if(sealed){counters.misses++;throw Error('Missing local response')}
  if(!pending.has(key)){
   pending.set(key,fetchLayer(resource,read,canopy).then(value=>{
    cache.set(key,value)
    counters.bytes+=value.body.length
    return value
   }).finally(()=>pending.delete(key)))
  }
  return pending.get(key)
 }
 const handle=async(req,res,next)=>{
  if(!req.url.startsWith('/_flight/'))return next()
  const range=req.headers.range||''
  const resource=identify(req.url,range)
  if(!resource||req.method!=='GET'||req.headers['sec-fetch-site']==='cross-site'){
   res.writeHead(400);res.end();return
  }
  try{
   const {body,headers,status}=await get(req.url+' '+range,resource)
   await delay(counters.delayMs)
   if(res.destroyed)return
   res.writeHead(status,{'Content-Length':body.length,'Cache-Control':'private, no-store',...headers})
   res.end(body)
  }catch{
   counters.errors++
   if(!res.destroyed){res.writeHead(503,{'Cache-Control':'no-store'});res.end()}
  }
 }
 const hosts=Object.fromEntries(Object.entries(layers).map(([k,[host]])=>[host,k]))
 return {handle,summary:()=>({...counters,responses:cache.size,sealed}),
  async seal(){
   sealed=true
   await Promise.allSettled([...pending.values()])
  },
  server:{name:'local-flight-replay',configurePreviewServer(server){server.middlewares.use(handle)}},
  worker:{name:'open-flight-sources',enforce:'pre',transform(src,id){
   if(id.endsWith('/src/earth/earth-worker.js'))return ';('+route.toString()+')('+JSON.stringify(hosts)+');\n'+src
  }}
 }
}
