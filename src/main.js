import {closeSelect} from './select.js'
import {readDisplay,saveDisplay,sceneryMode} from './flight-display.js'
import {displayControls} from './display-controls.js'
import {isPhone} from './device.js'
import {studioURL,mapStudioURL} from './library-link.js'
import {countFrame,openInfo} from './flight-stats.js'
import {followURL,followInterval,acceptFollow} from './traffic.js'
import {readView,encodeView,flightParams,safeRadius} from './view.js'
import {createIcons,Search,SlidersHorizontal,Plus,Minus,Earth,Info,History,Camera,Layers,Maximize,ArrowLeft,RotateCcw,MoveHorizontal,Plane,ArrowDown,EyeOff,ChevronDown,Pause,Play,X,MapPin,Navigation,Link,Scan,Box,Globe,Maximize2,Minimize2,ArrowUpRight} from 'lucide'
import {Track,clamp,replayAt,plausibleRoute,displayedAltitude} from './motion.js'
import {interpolateElevation} from './clearance.js'
import {identity,displayCall,flightTerm,displayedFlight,matchesMetadata} from './catalog.js'
import {makeMap} from './map.js'
import {resolveModel,modelNotice,sendSelection} from './model-options.js'
const $=id=>document.getElementById(id)
const icons={Search,SlidersHorizontal,Plus,Minus,Earth,Info,History,Camera,Layers,Maximize,ArrowLeft,RotateCcw,MoveHorizontal,Plane,ArrowDown,EyeOff,ChevronDown,Pause,Play,X,MapPin,Navigation,Link,Scan,Box,Globe,Maximize2,Minimize2,ArrowUpRight}
const renderIcons=()=>createIcons({icons})
renderIcons()
const root=$('viewer'),query=$('query'),results=$('matches'),params=new URLSearchParams(location.search)
const phone=isPhone(navigator)
const display=readDisplay(params)
if(phone)root.classList.add('phone')
let initialView=(params.has('replay')||params.has('flight'))?readView(params):null
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)')
const narrowSearch=matchMedia('(max-width:374px)'),fullHint=query.placeholder
const fitSearch=()=>{
 if(phone)query.placeholder=narrowSearch.matches?'Search':'Flight or place'
 else query.placeholder=narrowSearch.matches?'Find a flight':fullHint
}
narrowSearch.addEventListener('change',fitSearch)
fitSearch()
const home={lat:40.67,lon:-73.82,zoom:8.55}
let timer,messageTimer,active=null,lastNow=0,stale=true,requestId=0,working=false,lookupId=0,option=-1
let remaining,dailyLimit,resumeAt=0
let places={towns:[],ports:[]}
const fmt=x=>Math.round(x).toLocaleString('en-US')
function toast(value,delay=4200){
 clearTimeout(messageTimer);$('message').textContent=value;$('message').hidden=!value
 if(delay&&value)messageTimer=setTimeout(()=>toast(''),delay)
}
async function json(url){
 const r=await fetch(url)
 const v=await r.json()
 if(Number.isFinite(v.remaining))remaining=v.remaining
 if(Number.isFinite(v.dailyLimit))dailyLimit=v.dailyLimit
 if(r.status===429&&v.retry)resumeAt=Date.now()+v.retry*1000
 if(!r.ok)throw Object.assign(Error(v.error||'Unable to load data'),{retry:v.retry})
 return v
}
const [config,library,example,codes,detailLibrary,tails,air]=await Promise.all([
 ...['/api/config?map=1','/data/catalog.json','/data/dal988.json','/data/airlines.json','/data/detail.json','/data/tails.json'].map(json),
 phone?null:import('./air-mode.js')
])
library.detail=detailLibrary;library.tails=tails
const recordings={
 DAL988:{name:'Delta 988',place:'Blue Ridge Mountains',type:'A320',data:example},
 DAL2702:{name:'Delta 2702',place:'New York · JFK approach',type:'A21N'},
 UAL1558:{name:'United 1558',place:'San Francisco to the Sierra Nevada',type:'B77W'},
 BAW6RB:{name:'British Airways 6RB',place:'Philadelphia approach',type:'A35K'},
 DAL1226:{name:'Delta 1226',place:'Atlanta · Runway approach',type:'B712'},
 DAL1420:{name:'Delta 1420',place:'Colorado Rockies',type:'A21N'},
 RPA5753:{name:'Republic 5753',place:'Hudson River · Manhattan',type:'E170'},
 UAL441:{name:'United 441',place:'Newark · Runway approach',type:'B763'}
}
const sound=air?new air.EngineAudio():null
let world=null,tiles=null
if(import.meta.hot){
 import.meta.hot.on('3dair:source-updated',()=>console.info('3DAir kept this flight running. Refresh to load the latest local edits.'))
}
const atlas=await makeMap(home,library,select,regionChanged,phone)
const regions=[['New York',40.67,-73.82],['San Francisco',37.64,-122.22],['Atlanta',33.7,-84.4],['Swiss Alps',46.8,8.2],['London',51.48,-.35],['São Paulo',-23.49,-46.54],['Tokyo',35.56,139.87],['Sydney',-33.91,151.18]]
json('/data/places.json').then(d=>{places=d;atlas.setTowns(d.towns)}).catch(()=>{})
const rows=()=>[...document.querySelectorAll('.drop')]
const closeMenus=()=>{
 closeSelect()
 rows().forEach(x=>x.hidden=true)
 query.setAttribute('aria-expanded','false');query.removeAttribute('aria-activedescendant');option=-1
}
new ResizeObserver(([entry])=>root.style.setProperty('--credit-height',entry.contentRect.height+'px')).observe($('credits'))
new ResizeObserver(([entry])=>root.style.setProperty('--card-height',entry.target.offsetHeight+'px')).observe($('card'))
function toggleMenu(name){
 const open=$(name).hidden;closeMenus();$(name).hidden=!open
}
const controls=air?displayControls(display,{
 engine:changeEngine,
 resolution(value){
  display.resolution=value
  saveDisplay('resolution',value)
  if(world){
   world.resolution=value
   if(world.scene)world.size()
  }
  controls.sync(world)
  if(active?.flying)viewURL()
 },
 scenery:changeScenery,
 lighting(value){world.atmo.lighting=value;viewURL()},
 edge(value){world.fullEdges=value==='4';saveDisplay('edges',value);world.replayFrames.reset()}
}):null
const tileActivity=()=>world.engine!=='cesium'||world.mode==='photo'
async function ionToken(){
 if(!config.ion)config.ion=(await json('/api/config')).ion
 return config.ion
}
function releaseWorld(){
 if(!world)return
 tiles?.destroy()
 world.destroy()
 world=tiles=null
}
async function prepareWorld(a){
 const {engine}=display
 const [Renderer,ion]=await Promise.all([air.renderer(engine),engine==='cesium'?ionToken().catch(()=>''):''])
 if(active!==a)return
 if(!ion&&engine==='cesium'){
  display.engine='open';display.mode='terrain'
  a.fallback='Cesium ion unavailable. Showing Open Scenery.'
  return prepareWorld(a)
 }
 if(world?.engine!==engine||world?.lost){
  releaseWorld()
  const next=world=new Renderer({...config,ion,resolution:display.resolution},toast,library,{
   current:()=>active,interrupted:()=>{if(world===next)interrupted()}
  })
  next.onScenery=(value,reason)=>{
   if(world!==next||!active)return
   display.mode=value
   controls.sync(next)
   $('activityChoice').hidden=!tileActivity()
   // A rejected ion endpoint can resolve before the map has finished
   // zooming. Keep the reason until the flight is actually on screen.
   if(reason){
    if(active.flying&&!active.switching)toast(reason)
    else active.fallback=reason
   }
   if(active.flying&&!active.switching)viewURL()
  }
  tiles=new air.TilePanel(next,()=>active,viewURL,closeMenus)
 }else world.config.ion=ion
 world.replay=!!a.replay
 world.mode=display.mode
 root.classList.toggle('open-engine',engine!=='cesium')
 controls.sync(world)
}
function attachFlight(a){
 $('paint').previousElementSibling.textContent=world.aircraft.house?'3DAir livery':'Aircraft paint'
 $('paint').checked=world.aircraft.painted;$('paint').disabled=!world.aircraft.hasPaint
 $('activityChoice').hidden=!tileActivity()
 if(world.activity&&!tileActivity())tiles.setOpen(false)
 controls.sync(world)
 sound.attach(world.aircraft,a.id)
}
async function changeEngine(engine){
 const a=active
 if(a?.switching||a&&!a.flying||world?.lost&&a){controls.sync(world);return}
 const previous={...display}
 display.engine=engine;display.mode=sceneryMode(engine)
 controls.sync(world)
 if(!a){
  releaseWorld()
  saveDisplay('engine',engine)
  return
 }
 // Keep the live track (including its interpolation history) and replay
 // clock. The previous renderer and its tile queues must stop before the
 // next one starts. Do not select or record another flight.
 const view=readView(encodeView(a,world))
 view.cam={...world.target}
 const transfer=world.transfer,activity=!!world.activity
 a.switching=previous
 closeMenus()
 setSwitching(true)
 sound.detach()
 toast('Switching scenery…',0)
 const valid=()=>active===a
 try{
  await holdFlight(a)
  if(!valid())return
  await prepareWorld(a)
  if(!valid())return
  view.scenery=display.mode
  const loaded=await world.load(a.sample(),a.id,transfer,view,{sample:a.sample,valid,minimal:true})
  if(!valid())return
  if(!loaded)throw Error('Aircraft unavailable')
  world.draw(a.sample(),1)
  attachFlight(a)
  a.switching=false
  setSwitching(false)
  a.progress=1;a.cameraTime=performance.now();a.framesAt=null
  if(a.replay)a.start=a.cameraTime-a.ms
  if(!a.replay)world.nearby.reports(atlas.records(),a.sample())
  if(activity&&tileActivity())tiles.setOpen(true)
  if(world.engine===engine)saveDisplay('engine',engine)
  viewURL()
  updateCard(a.sample())
  $('orbit').focus({preventScroll:true})
  toast(a.fallback||'')
  a.fallback=null
 }catch{
  if(valid()){back();toast('Could not switch the 3D view. Try another engine.')}
 }
}
// Keep the last composited flight (including the visible credits) on screen
// while the browser releases the old WebGL contexts. Never read pixels back
// into JS or keep a second copy of the ground renderer running.
async function holdFlight(a){
 const cover=()=>{if(active===a)root.classList.add('switching')}
 if(!document.startViewTransition||document.hidden)return cover()
 try{
  root.classList.add('handoff')
  const frame=a.handoff=document.startViewTransition(cover)
  frame.ready.catch(()=>{}) // A resize or the Map button can skip the transition.
  await frame.updateCallbackDone
 }catch{cover()}
}
function setSwitching(value){
 if(!value){
  active.handoff?.skipTransition()
  active.handoff=null
  root.classList.remove('switching','handoff')
 }
 for(const id of ['flightTools','card','orbit','overview','restoreOverview','tileActivity'])$(id).inert=value
}
async function changeScenery(mode){
 const w=world,a=active
 if(!a?.flying||a.switching||w?.engine!=='cesium')return
 const panel=!!w.activity
 const button=$('scenery')
 button.disabled=true
 toast('Loading scenery…',0)
 try{
  if(panel)tiles.setOpen(false)
  await w.scenery(mode)
  if(active!==a||w!==world||a.switching)return
  toast('')
 }catch{
  if(active!==a||w!==world||a.switching)return
  controls.sync(w)
  toast('Could not load that layer. Keeping the current scenery.')
 }finally{
  button.disabled=false
  if(active===a&&w===world&&!a.switching&&panel&&tileActivity())tiles.setOpen(true)
 }
}
function schedule(delay=config.refresh){
 clearTimeout(timer)
 if(!document.hidden&&!active?.replay)timer=setTimeout(refresh,Math.max(delay,resumeAt-Date.now()))
}
function regionChanged(){if(!active)schedule(440)}
async function refresh(){
 if(document.hidden||active?.replay)return
 const prev=active,r=atlas.region(),n=++requestId,start=Date.now()
 const url=prev?followURL(prev,world?.nearby?.enabled)+'&follow='+encodeURIComponent(prev.track.current.id):'/api/traffic?'+new URLSearchParams(r)
 let delay=config.refresh
 try{
  const data=await json(url)
  const {flights,now}=data
  if(n!==requestId||prev!==active)return
  if(prev){
   const received=Date.now()
   prev.lastRequest=received-start
   if(acceptFollow(prev,data,received))prev.ageAtReceipt=received-prev.track.current.at
   if(world?.nearby&&url.startsWith('/api/traffic?')){
    world.nearby.reports(flights,prev.track.sample())
    prev.receivedTraffic=true
   }
   prev.cadence=followInterval(prev,config.refresh)
   delay=Math.max(1000,prev.cadence-(Date.now()-start))
  }else{
   atlas.update(flights,r)
   lastNow=now;stale=false
   $('area').textContent='Within '+r.r+' nm'
   if(!flights.length)toast('No airborne reports here. Move the map or search another region.')
   else if(!phone&&!flights.some(f=>atlas.track(f.id)?.model?.key))toast('No aircraft with a 3D model here. Enable all traffic in map options.')
  }
 }catch(err){
  if(prev!==active||n!==requestId)return
  if(prev){
   prev.feedError=err.retry?'Rate limited':'Reconnecting'
   prev.failures=(prev.failures||0)+1
   delay=Math.max(followInterval(prev,config.refresh),(err.retry||0)*1000)
  }else{
   stale=true
   delay=Math.max(30000,(err.retry||0)*1000)
   $('feed').textContent=err.message
   toast(err.message+'. Recorded flights are available in map options.',7500)
  }
 }finally{if(n===requestId)schedule(delay)}
}
async function replay(call='DAL988',seconds=0){
 const item=recordings[call]
 if(!item||active)return
 sound?.prime()
 const seq=++lookupId
 try{
  item.data??=await json('/data/'+call.toLowerCase()+'.json')
  if(seq!==lookupId||active)return
  const points=item.data.points
  const ms=clamp(Number(seconds)||0,0,(points.at(-1).at-points[0].at)/1000)*1000
  return select(replayAt(points,ms),points,ms)
 }catch{toast('This recording is unavailable.')}
}
function replayList(){
 closeMenus();results.replaceChildren();results.hidden=false
 query.setAttribute('aria-expanded','true')
 for(const [call,record] of Object.entries(recordings)){
  addResult('history',record.name,record.place,record.type,()=>replay(call))
 }
 renderIcons()
}
function addResult(icon,title,subtitle,meta,click){
 const el=document.createElement('button')
 el.type='button';el.id='result-'+results.children.length;el.setAttribute('role','option')
 const i=document.createElement('i');i.setAttribute('data-lucide',icon)
 const s=document.createElement('span');s.textContent=title
 if(subtitle){let p=document.createElement('small');p.textContent=subtitle;s.appendChild(p)}
 const m=document.createElement('small');m.textContent=meta||''
 el.append(i,s,m)
 el.onclick=()=>{closeMenus();query.blur();query.value='';click()}
 results.appendChild(el)
}
function regionResult([name,lat,lon],desc=''){addResult('map-pin',name,'',desc,()=>atlas.locate(lat,lon))}
function normalize(s){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase()}
function showMatches(regionsOnly=false){
 if(active)return
 closeMenus();results.hidden=false;results.replaceChildren();query.setAttribute('aria-expanded','true')
 const value=normalize(query.value)
 const term=flightTerm(value,codes)
 const score=f=>{
  const v=[f.call,f.reg,f.id,f.type]
  if(v.includes(value)||f.call===term)return 3
  if(v.some(s=>s.startsWith(value))||f.call.startsWith(term))return 2
  if(v.some(s=>s.includes(value))||normalize(identity(f,library).airline).includes(value))return 1
  return 0
 }
 const matches=atlas.records().filter(f=>!value||score(f)).sort((a,b)=>score(b)-score(a))
 const focus=atlas.visible().map(p=>p.report)
 const list=value?matches:focus.filter(f=>identity(f,library).paint).sort((a,b)=>Number(b.type==='A320')-Number(a.type==='A320'))
 const exact=/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(term)&&!matches.some(f=>score(f)===3)
 const worldwide=()=>addResult('search','Find '+value+' worldwide',term!==value?'Operating callsign '+term:'Callsign, registration or ICAO hex','',()=>globalLookup(term))
 if(exact)worldwide()
 if(!regionsOnly)for(const f of list.slice(0,value?5:3)){
  const id=resolveModel(f,library)
  addResult('plane',displayCall(f),[displayedFlight(f.call,codes),id.airline,id.name].filter(Boolean).join(' · '),phone?f.reg||f.type:!id.key?'Map only':id.approx?'Approximate 3D':f.reg||'3D',()=>select(f))
 }
 if(value){
  const filtered=places.ports.filter(t=>t[4]===value||t[5]===value).slice(0,3)
  for(const [name,c,lat,lon,iata,icao] of filtered)regionResult([name,lat,lon],iata+' · '+icao)
  for(const [name,c,lat,lon] of places.towns.filter(t=>normalize(t[0]).startsWith(value)).slice(0,4))regionResult([name,lat,lon],c)
  if(!exact&&/^[A-Z0-9-]{3,10}$/.test(term))worldwide()
 }else{
  if(!regionsOnly)addResult('history','Recorded flights','City approaches and mountain crossings','',replayList)
  for(const r of regions.slice(0,regionsOnly?8:4))regionResult(r)
 }
 if(!results.children.length){const p=document.createElement('p');p.textContent='No matches. Try an airport code or a callsign.';results.appendChild(p)}
 renderIcons()
}
async function globalLookup(term){
 const ticket=++lookupId
 toast('Looking up '+term+'…',0)
 try{
  const by=/^~?[A-F0-9]{6}$/.test(term)?'hex':term.includes('-')||/^N\d/.test(term)?'reg':'call'
  let r=await json('/api/find?by='+by+'&q='+encodeURIComponent(term))
  if(!r.flights.length&&by==='call')r=await json('/api/find?by=reg&q='+encodeURIComponent(term))
  if(ticket!==lookupId||active)return
  if(by==='hex')r.flights=r.flights.filter(f=>f.id===term)
  if(!r.flights.length){toast('No live match for '+term+'. Try the operating callsign or registration.');return}
  toast('');select(r.flights.find(f=>[f.call,f.reg,f.id].includes(term))||r.flights[0])
 }catch(e){if(ticket===lookupId&&!active)toast(e.message)}
}
$('lookup').onsubmit=e=>{e.preventDefault();if(results.hidden)showMatches();results.querySelectorAll('button')[Math.max(0,option)]?.click()}
query.onkeydown=e=>{
 if(!['ArrowDown','ArrowUp'].includes(e.key))return
 e.preventDefault()
 if(results.hidden)showMatches()
 const buttons=[...results.querySelectorAll('button')]
 if(!buttons.length)return
 option=option<0?(e.key==='ArrowDown'?0:buttons.length-1):(option+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length
 buttons.forEach((b,i)=>b.setAttribute('aria-selected',String(option===i)))
 query.setAttribute('aria-activedescendant',buttons[option].id)
 buttons[option].scrollIntoView({block:'nearest'})
}
query.oninput=()=>{lookupId++;showMatches()}
query.onfocus=()=>showMatches()
$('regions').onclick=()=>{query.value='';showMatches(true)}
$('library').onclick=()=>{location.href='/fleet.html'}
$('requests').onclick=()=>{location.href='/requests.html'}
$('evaluation').onclick=()=>{location.href='/evaluation.html'}
$('settings').onclick=()=>toggleMenu('options')
$('brand').onclick=()=>{closeMenus();atlas.locate(home.lat,home.lon,home.zoom)}
$('replay').onclick=replayList
$('view').onclick=()=>toggleMenu('cameras')
$('layers').onclick=()=>toggleMenu('sceneSettings')
$('expand').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await root.requestFullscreen()}catch{toast('Fullscreen is unavailable in this browser.')}}
$('fold').onclick=()=>$('card').classList.toggle('compact')
const shortScreen=matchMedia(phone?'(max-height:509px)':'(max-height:509px), (max-width:650px) and (max-height:740px)')
shortScreen.addEventListener('change',e=>{
 if(active)$('card').classList.toggle('compact',e.matches)
})
$('inspect').onclick=()=>{closeMenus();world.inspect();$('orbit').focus()}
function viewURL(){
 if(!active||active.switching||(!phone&&!active.flying))return null
 const url=new URL(location.pathname,location.origin)
 url.search=(phone?flightParams(active):encodeView(active,world)).toString()
 if(world?.activity)url.searchParams.set('tiles',world.globeOnly?'globe':'1')
 history.replaceState(null,'',url)
 return url.href
}
$('exterior').onclick=()=>{
 closeMenus()
 if(!active?.flying)return
 const path=studioURL(active.id,active.sample().reg,world.aircraft,detailLibrary)
 if(!path)return
 viewURL()
 window.open(path,'_blank','noopener')
}
$('copy').onclick=async()=>{
 closeMenus()
 const url=viewURL()
 if(!url)return
 try{await navigator.clipboard.writeText(url);toast('Local view link copied',1800)}
 catch{toast('The address bar now has this view link.')}
}
$('clean').onclick=()=>{closeMenus();root.classList.add('hiddenUI');toast('Press H or tap to show controls',2900)}
$('close').onclick=()=>$('info').close()
document.querySelectorAll('.about').forEach(x=>x.onclick=()=>{closeMenus();openInfo(world,active,resumeAt)})
document.querySelectorAll('[data-camera]').forEach(x=>x.onclick=()=>{world.pose(x.dataset.camera);closeMenus();$('orbit').focus()})
$('paint').onchange=async e=>{
 const flight=active
 if(!flight?.flying)return
 if(world.lost){e.target.checked=world.aircraft.painted;return}
 const target=world
 world.aircraft.toggle(e.target.checked)
 const label='Loading '+flight.id.name+'…'
 const notice=setTimeout(()=>{if(active===flight)toast(label,0)},220)
 try{
  if(await world.prepareAircraft()&&active===flight&&world===target&&!flight.switching)updateCard(flight.sample())
 }catch{if(active===flight&&world===target&&!target.lost)interrupted()}
 finally{
  clearTimeout(notice)
  if(active===flight&&$('message').textContent===label)toast('')
 }
}
$('clouds').onchange=e=>world.atmo.enabled=e.target.checked
$('water').onchange=e=>world.atmo.water.enabled=e.target.checked
$('names3d').onchange=e=>world.names.enabled=e.target.checked
$('nearby').onchange=e=>{
 world.nearby.enabled=e.target.checked
 if(!e.target.checked)world.nearby.clear()
 else if(active&&!active.replay)world.nearby.reports(atlas.records(),active.sample())
}
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.select-panel,.drop,#searchBox,#flightTools,#regions'))closeMenus()
})
$('orbit').addEventListener('click',()=>{if(root.classList.contains('hiddenUI')){root.classList.remove('hiddenUI');toast('')}})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){clearTimeout(timer);if(active){world?.suspend?.();active.framesAt=null}}
 else if(!active?.replay)schedule(180)
})
document.addEventListener('keydown',e=>{
 if($('info').open)return
 if(active?.switching){if(e.key==='Escape')back();return}
 if(world?.globeOnly&&e.key!=='Escape')return
 if(e.key==='Escape'){
  if(rows().some(t=>!t.hidden)){closeMenus();query.blur()}
  else if(world?.overview?.active&&world.overview.large)world.overview.setLarge(false)
  else if(world?.activity&&!world.globeOnly)tiles.setOpen(false)
  else if(active&&world&&(world.picking||world.focusPoint)){world.clearFocus();toast('')}
  else if(active)back()
 }else if(active?.flying&&e.key.toLowerCase()==='h')root.classList.toggle('hiddenUI')
 else if(active?.flying&&['t','o'].includes(e.key.toLowerCase())&&!e.repeat&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.target.closest('input:not([type=range],[type=checkbox]),select,textarea,[contenteditable]')){
  e.preventDefault();closeMenus();root.classList.remove('hiddenUI')
  if(e.key.toLowerCase()==='o')world.overview?.setOpen(!world.overview.active)
  else if(tileActivity())$('showActivity').click()
  else toast('Tile activity is available with Google 3D scenery.')
 }
 else if(!active&&e.key==='/'&&document.activeElement!==query){e.preventDefault();query.focus()}
})
function currentReplay(a){
 if(!a.paused&&!a.switching&&!world?.lost&&(a.flying||phone))a.ms=Math.min(a.duration,performance.now()-a.start)
 if(a.ms>=a.duration&&!a.paused){a.paused=true;pauseIcon();if(phone)viewURL()}
 return replayAt(a.replay,a.ms)
}
function pauseIcon(){
 $('pause').innerHTML=active?.paused?'<i data-lucide="play"></i>':'<i data-lucide="pause"></i>'
 renderIcons()
}
$('pause').onclick=()=>{
 if(!active?.replay)return
 tiles?.resume()
 if(active.ms>=active.duration)active.ms=0
 active.paused=!active.paused
 active.start=performance.now()-active.ms;pauseIcon();viewURL()
 if(phone)updateCard(active.sample())
}
$('scrub').oninput=e=>{
 if(!active?.replay)return
 tiles?.resume()
 world?.aircraft?.rig?.resetConfiguration()
 world?.probe?.clear()
 if(world?.probe)world.probe.next=performance.now()+155
 active.ms=active.duration*Number(e.target.value)
 active.start=performance.now()-active.ms
 updateCard(active.sample())
}
if(phone)$('scrub').onchange=viewURL
function updateCard(f){
 if(!active)return
 const a=active,id=a.id,age=Math.max(0,Math.round((Date.now()-f.at)/1000))
 const alt=displayedAltitude(f)
 $('altLabel').textContent=f.onGround?'Position':f.geo==null?'Pressure altitude':f.undulation==null?'Geometric altitude':'Altitude (MSL)'
 const data=(k,value,unit)=>{$(k).textContent=value+' ';const tag=document.createElement('small');tag.textContent=unit;$(k).appendChild(tag)}
 if(f.onGround)data('alt','Ground','')
 else data('alt',fmt(alt),'ft')
 data('speed',f.noSpeed&&f.motionUnknown?'—':fmt(f.gs),'kt')
 data('track',f.noTrack&&f.motionUnknown?'—':String((Math.round(f.track)+360)%360).padStart(3,'0')+'°','')
 const held=!a.replay&&a.track.held()
 const t=a.replay?'Replay':a.feedError==='Rate limited'?'Rate limited':age>35?'Signal stale':f.onGround?'On ground':held?'Position held':a.track.buffer>.5?'Interpolated':age>3||f.noSpeed||f.noTrack?'Estimated':'Live'
 $('call').textContent=displayCall(f)
 const small=document.createElement('small');small.textContent=t;$('call').appendChild(small)
 const registered=a.registration||(f.equipment&&f.equipment.reg===f.reg&&f.equipment.code===id.type?f.equipment:null)
 const label=registered?.code===id.type?registered.manufacturer+' '+registered.model:a.plane?.model&&/^A3[0-9]{2} \d+/.test(a.plane.model)?'Airbus '+a.plane.model.replace(' ','-'):id.name
 const code=id.approx&&id.type&&id.type!=='ZZZZ'&&label!==id.type?' ('+id.type+')':''
 const desc=[id.airline,label+code,f.reg].filter(Boolean)
 const route=plausibleRoute(a.replay?f:a.track.current,a.route)?a.route:null
 $('route').hidden=!route
 if(route)$('route').textContent=route.from.code+' → '+route.to.code+' · Callsign match'
 $('detail').textContent=desc.join(' · ')
 const notes=[]
 if(a.replay){
  const d=new Date(f.at)
  notes.push(d.toISOString().slice(0,10)+' · '+d.toISOString().slice(11,19)+' UTC')
  $('scrub').value=String(a.ms/a.duration)
  $('elapsed').textContent=Math.floor(a.ms/60000)+':'+String(Math.floor(a.ms/1000)%60).padStart(2,'0')
 }else if(held)notes.push((t!=='Position held'?'Position held · ':'')+age+'s since report')
 else notes.push('Last report '+age+'s ago')
 if(a.feedError&&a.feedError!==t)notes.push(a.feedError)
 if(t==='Rate limited'&&resumeAt>Date.now())notes.push('Retry in '+Math.ceil((resumeAt-Date.now())/1000)+'s')
 if(phone){
  if(f.runway)notes.push('Near '+f.runway.airport+' '+f.runway.end)
  $('flightNote').textContent=notes.join(' · ')
  return
 }
 if(world.atmo?.lighting!=='local')notes.push(world.atmo.lighting==='day'?'Daylight override':world.atmo.lighting==='night'?'Night override':'Golden hour override')
 if(f.reportedType)notes.push('FAA match · reported '+f.reportedType)
 else if(id.corrected)notes.push('Reported '+f.type+' · matched '+id.type)
 const notice=modelNotice(id)
 if($('modelNotice').textContent!==notice)$('modelNotice').textContent=notice
 $('modelNotice').hidden=!notice
 if(id.adapted)notes.push('Adapted geometry')
 if(id.profile&&!id.approx)notes.push('Reference model')
 const house=world.aircraft?.house&&world.aircraft.painted
 if(house)notes.push('3DAir livery')
 else if(id.approx&&!id.paint)notes.push('Illustrative finish')
 else if(world.aircraft?.painted&&world.aircraft.lettered&&!id.paint)notes.push('Registration only')
 else if(!world.aircraft?.painted||!id.paint)notes.push('Base paint')
 else if(id.finish)notes.push(id.finish)
 if(f.runway)notes.push('Near '+f.runway.airport+' '+f.runway.end)
 if(world.last?.limited)notes.push('3D height limited by terrain')
 $('flightNote').textContent=notes.join(' · ')
 $('flightInfo').textContent=desc.join(' · ')+' · '+f.lat.toFixed(5)+'°, '+f.lon.toFixed(5)+'° · '+(f.geo==null?'No geometric altitude':fmt(f.geo)+' ft geometric')+(f.baro!=null?' · '+fmt(f.baro)+' ft pressure':'')+'. '+(house?'Airline paint unavailable. This is the illustrative 3DAir livery.':!world.aircraft?.painted?'Base finish.':id.paint?(id.viaPartner?'Airline paint inferred from the operating partnership.':id.verified?'Paint matched by registration.':'Airline paint inferred from the callsign.'):id.approx?'Markings belong to the substitute exterior.':'Original base finish.')+(world.aircraft?.lettered&&world.aircraft?.painted?' Registration applied for this flight.':'')+(id.observation?' Paint reference checked '+id.observation+'.':'')+(id.corrected?' Feed reported '+f.type+'. Registration and Mode S identify '+id.type+'.':'')+(id.profile?' Reconstructed from measured aircraft sections.':'')+' '+(id.approx?notice+' ':'')+(Number.isFinite(world.last?.agl)?' Estimated clearance '+fmt(world.last.agl/.3048)+' ft above terrain.':'')+(id.detail?' Detailed '+(id.approx?id.base:id.name)+' exterior.':'')
 const gear=world.aircraft?.rig?.gearStatus
 if(gear)$('flightInfo').textContent+=' Landing gear is '+gear+' (estimated from height and motion).'
 if(registered){
  const v=[registered.manufacturer+' '+registered.model,registered.year,registered.engine].filter(Boolean).join(' · ')
  $('flightInfo').textContent+=' '+(registered.agency||'FAA')+' registry ('+registered.asOf+') '+v+'.'
  if(registered.agency==='ANAC')$('flightInfo').textContent+=' Matched by registration and reported type within Brazil’s transponder range.'
  if(registered.ship)$('flightInfo').textContent+=' Delta Museum lists ship '+registered.ship+' with '+registered.listedEngine+' engines.'
  $('flightInfo').textContent+=' The render may differ in engine or equipment details.'
 }
 const atm=world.atmo,m=atm?.report
 if(atm?.enabled&&m){
  const bases=m.layers.map(d=>fmt(d.ft)+' ft '+({BKN:'broken',OVC:'overcast',FEW:'few',SCT:'scattered',OVX:'obscured'})[d.cover]).join(', ')
  $('flightInfo').textContent+=' '+m.code+' at '+new Date(m.at).toISOString().slice(11,16)+' UTC, '+fmt(m.dist)+' km away.'+(bases?' Observed cloud bases above the airport at '+bases+'.':m.clear?' Clear below reporting limits.':'')
 }else if(atm?.enabled&&atm.weather)$('flightInfo').textContent+=' Regional cloud estimate.'
 else if(atm?.enabled)$('flightInfo').textContent+=' Cloud observations unavailable.'
 else $('flightInfo').textContent+=' Clouds are off.'
}
function recordSelection(a,shown=false,failed=false){
 if(!a||a.logged||a.replay)return
 a.logged=true
 sendSelection(a.id,{shown,failed})
}
window.addEventListener('pagehide',()=>recordSelection(active))
async function select(f,points=null,startMs=0){
 if(active)return
 lookupId++
 const id=resolveModel(f,library)
 closeMenus();query.blur()
 if(!phone&&!id.key){recordSelection({id,replay:points});$('allTraffic').checked=true;$('allTraffic').dispatchEvent(new Event('change'));atlas.locate(f.lat,f.lon,10);toast(displayCall(f)+' · '+modelNotice(id));return}
 if(air&&!air.availableModel(id)){
  atlas.locate(f.lat,f.lon,10)
  toast(displayCall(f)+' · '+(id.renderType||id.type||'Aircraft')+' web model isn’t installed. See Aircraft Lab for setup.',6000)
  return
 }
 sound?.prime()
 clearTimeout(timer);requestId++
 const origin={center:atlas.map.getCenter(),zoom:atlas.map.getZoom()}
 const elsewhere=!atlas.map.getBounds().contains([f.lat,f.lon])
 if(!phone&&elsewhere)atlas.locate(f.lat,f.lon,7.4)
 clearTimeout(timer)
 const same=points?null:atlas.track(f.id)
 if(same)same.update(f)
 const initial=initialView;initialView=null
 const testTiles=!phone&&initial&&(display.engine!=='cesium'||display.mode==='photo')
 const trial=testTiles&&params.get('tiles')==='globe'
 // Restoring an existing Air tab, including a local development refresh,
 // should resume directly at aircraft level.
 const minimal=trial||reducedMotion.matches||!!initial&&performance.getEntriesByType('navigation')[0]?.type==='reload'
 const a=active={id,origin,remaining,dailyLimit,track:same||new Track(f),replay:points,start:performance.now()-startMs,ms:startMs,duration:points?points.at(-1).at-points[0].at:0,paused:!!(points&&initial?.paused)}
 a.sample=()=>{
  if(points)return currentReplay(a)
  if(phone)return a.track.sample()
  // Only constrain prediction with terrain sampled at the reported fix,
  // never at a different location reached by a previous projection.
  a.track.ground=interpolateElevation(world?.probe?.surface,a.track.current)??a.track.ground
  return a.track.sample()
 }
 if(import.meta.hot)import.meta.hot.send('3dair:flight',true)
 root.classList.add(phone?'mapFlight':'travel');$('back').hidden=false
 $('trafficChoice').hidden=!!points
 $('playback').hidden=!points
 if(points)pauseIcon()
 $('card').classList.toggle('compact',shortScreen.matches)
 const valid=()=>active===a
 // A flight selected late in a map interval can already be 20 seconds
 // old. Start following during the zoom instead of waiting for 3D tiles.
 if(!points)schedule(Math.max(350,followInterval(a,config.refresh)-(Date.now()-a.track.current.at)))
 if(!(phone&&points)&&/^A[A-F0-9]{5}$/.test(f.id)&&/^N[1-9][0-9]{0,4}[A-Z]{0,2}$/.test(f.reg)){
  json('/api/airframe?'+new URLSearchParams({q:f.id,reg:f.reg,call:f.call||''})).then(({plane})=>{
   if(valid()&&plane?.reg===f.reg)a.registration=plane
  }).catch(()=>{})
 }
 if(!points&&/^[0-9A-F]{6}$/.test(f.id)){
  json('/api/details?'+new URLSearchParams({q:f.id,call:f.call})).then(({plane,route})=>{
   if(!valid())return
   if(matchesMetadata(f,plane))a.plane=plane
   if(plausibleRoute(f,route))a.route=route
  }).catch(()=>{})
  if($('trails').checked)json('/api/trace?q='+f.id).then(({points})=>{
   if(!valid()||!points?.length)return
   const first=a.track.history[0].at
   let start=points.findLastIndex((p,i)=>i>0&&p.at-points[i-1].at>120000)
   const past=points.slice(Math.max(start,0)).filter(p=>p.at<first&&p.at>first-1800000)
   if(past.length&&first-past.at(-1).at<120000)a.track.history=past.concat(a.track.history)
  }).catch(()=>{})
 }
 if(phone){
  toast('')
  $('mapNotice').hidden=false
  $('lab').href=mapStudioURL(id,f.reg,detailLibrary)
  const fix=a.sample()
  updateCard(fix)
  atlas.showFlight(a,fix)
  viewURL()
  return
 }
 const notice=setTimeout(()=>{if(valid())toast(world?.aircraft?.body&&!world.aircraft.preparing?'Preparing 3D terrain…':'Loading '+id.name+'…',0)},2400)
 try{
  const transfer=atlas.transfer(f)
  const load=prepareWorld(a).then(()=>{
   if(!valid())return
   if(initial)initial.scenery=display.mode
   if(testTiles&&(trial||params.get('tiles')==='1'))tiles.setOpen(true,trial)
   return world.load(f,id,transfer,initial,{sample:a.sample,valid,minimal,onModel:chosen=>{
    a.id=chosen
    recordSelection(a,true)
   }})
  })
  const fly=atlas.approach(a.sample,valid,minimal?0:1750,transfer).then(()=>{a.centered=true})
  const [loaded]=await Promise.all([load,fly])
  if(!valid())return
  if(!loaded)throw Error('Aircraft exterior unavailable')
  clearTimeout(notice);toast(a.fallback||'');a.fallback=null
  if(!points&&!a.receivedTraffic)world.nearby.reports(atlas.records(),a.sample())
  attachFlight(a)
  world.draw(a.sample(),minimal?1:0)
  atlas.marker(world.last)
  root.classList.add('follow');if(!world.globeOnly)$('orbit').focus()
  a.flying=performance.now();a.start=a.flying-a.ms
  a.cameraTime=a.flying;a.progress=minimal?1:0
  viewURL()
  updateCard(a.sample())
  setTimeout(()=>{if(valid())atlas.pause()},650)
 }catch(e){if(valid()){
  console.warn('Flight scene failed',id.key)
  const detail=String(e?.message||'')
  if(detail==='Aircraft exterior unavailable')recordSelection(a,false,true)
  const reason=detail.startsWith('Set the local')?detail:
   detail==='Aircraft exterior unavailable'?'No available exterior could load for '+id.name+'.':
   /WebGL|graphics context/i.test(detail)?'WebGL could not start. Check hardware acceleration.':
   !navigator.onLine?'You appear to be offline. Reconnect and try again.':
   /Cesium is unavailable|failed to fetch|network error/i.test(detail)?'A scene resource could not load. Try again.':
   'The '+id.name+' scene could not be prepared.'
  back();toast('Unable to open 3D. '+reason,7000)
 }}
 finally{clearTimeout(notice)}
}
function back(){
 if(!active)return
 recordSelection(active)
 sound?.detach()
 const {origin,track,replay,switching}=active
 setSwitching(false)
 if(!replay)atlas.retain(track)
 active=null;requestId++;initialView=null
 if(world?.activity)tiles.setOpen(false)
 if(import.meta.hot)import.meta.hot.send('3dair:flight',false)
 history.replaceState(null,'',location.pathname)
 clearTimeout(timer);toast('');closeMenus();root.classList.remove('follow','travel','hiddenUI','mapFlight')
 if(phone){$('mapNotice').hidden=true;$('lab').href='/fleet.html'}
 $('back').hidden=true;$('flightInfo').textContent=''
 atlas.restore(origin.center,origin.zoom)
 schedule(300)
 if(switching){
  // A cancelled or failed switch must not finish initializing WebGL on
  // the map or leave a choice that was never saved in the picker.
  releaseWorld()
  Object.assign(display,switching)
  controls.sync()
 }else world?.cancel()
}
$('back').onclick=back
function interrupted(){
 if(!active)return
 back();toast('3D rendering interrupted.')
}
let lastUpdate=0,lastDraw=0
function frame(now){
 requestAnimationFrame(frame)
 if(document.hidden||working)return
 working=true
 try{
  if(!active?.flying&&now-lastDraw>32){
   lastDraw=now
   if(phone&&active){
    if(!active.paused||active.lastMapMs!==active.ms){
     const f=active.sample()
     atlas.moveFlight(f)
     active.lastMapMs=active.ms
     if(active.paused||active.cardAt==null||now-active.cardAt>=250){
      active.cardAt=now
      updateCard(f)
     }
    }
   }else if(active?.centered)atlas.followWhileLoading(active.sample())
   atlas.redraw(Date.now())
  }
  if(active?.flying){
   if(active.switching||world?.lost){sound.update({level:0});return}
   const a=active,f=a.sample()
   // A GPU stall should not skip a whole section of the descent. Only the
   // camera eases through the gap. Aircraft positions keep their own clock.
   if(a.progress<1){
    a.progress=Math.min(1,a.progress+clamp(now-a.cameraTime,0,70)/2900)
    a.cameraTime=Math.max(a.cameraTime,now)
   }
   const t=a.progress
   if(world.activity?.hold&&!a.paused)tiles.resume()
   try{
    world.draw(f,t,!a.paused&&f.gs>0&&(a.replay||!a.track.held()),a.paused)
   }catch(error){
    if(!a.firstRestoredFrame)throw error
    interrupted()
    return
   }
   a.firstRestoredFrame=false
   if(world.activity)tiles.refresh(now)
   if(world.scene.requestRenderMode){a.framesAt=undefined;a.fps=undefined}
   else countFrame(a,now)
   a.agl=world.last?.agl
   sound.update({aim:world.aim,radius:Math.max(safeRadius,world.cam.z),power:world.magnification,level:a.paused?0:clamp((t-.36)/.64,0,1)})
   atlas.marker(world.last)
   if(now-lastUpdate>300)updateCard(f)
  }
  if(now-lastUpdate>300){
   lastUpdate=now
   if(!active&&lastNow&&!stale){
    const age=Math.max(0,Math.round((Date.now()-lastNow)/1000))
    $('feed').textContent=age>35?'Stale · '+age+'s':'Live · '+age+'s'
    $('live').classList.toggle('stale',age>35)
   }else if(stale)$('live').classList.add('stale')
  }
 }finally{working=false}
}
requestAnimationFrame(frame)
if(import.meta.env.DEV)window.airQA={atlas,get world(){return world},sound,select,replay,back,get active(){return active}}
if(Object.hasOwn(recordings,params.get('replay')))replay(params.get('replay'),params.get('t'))
else if(params.get('flight')?.match(/^[A-Za-z0-9~-]{3,10}$/))globalLookup(flightTerm(params.get('flight'),codes,{link:true})).finally(()=>{if(!active){initialView=null;refresh()}})
else refresh()
