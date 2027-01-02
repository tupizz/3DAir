import {Vector3} from 'three'
import {WheelAim,panAnchor} from './zoom.js'
import {orbitDelta,arrowDelta} from './drag.js'
import {presets,detailLimit,maxZoom} from './view.js'
import {clamp} from './motion.js'
import {compileTarget} from './aircraft-programs.js'
import {loadExterior} from './model-options.js'
import {Approach} from './streaming.js'
import {GlobePressure,RecentViews,sceneryBudget} from './scenery-memory.js'
import {TurnWindow,burstCapable} from './visible-requests.js'
import {displayScale} from './flight-display.js'

const $=id=>document.getElementById(id)

// Both ground renderers share the exterior, selection, zoom, approach and
// orbit contract. Only the active renderer owns listeners and GPU surfaces.
export class FlightView{
 constructor(config,notice,library,engine,ReplayFrames){
  this.engine=engine
  this.resolution=config.resolution
  this.listeners=new AbortController()
  this.library=library
  this.config=config
  this.notice=notice
  this.cam={a:-56,e:11,z:1}
  this.target={...this.cam}
  this.aim=new Vector3();this.wheel=new WheelAim()
  this.power=1;this.magnification=1
  this.seq=0;this.ticket=0
  this.fullEdges=false
  try{this.fullEdges=localStorage.getItem('3dair.edges')==='4'}catch{}
  const fine=matchMedia('(pointer: fine)').matches
  this.tileBudget=sceneryBudget(navigator.deviceMemory,navigator.hardwareConcurrency,fine)
  // A flight may switch networks. Consult the current data-saving hints
  // only when the visible queue has enough work for an extra batch.
  this.canBurst=()=>burstCapable(navigator.deviceMemory,navigator.hardwareConcurrency,fine,navigator.connection)
  this.turnWindow=new TurnWindow()
  this.replayFrames=new ReplayFrames()
  this.recentViews=new RecentViews()
  this.globePressure=new GlobePressure()
  this.newFrame=0
  this.resized=()=>{if(this.scene)this.size()}
  window.addEventListener('resize',this.resized)
  this.controls()
 }
 get globeOnly(){return this.activity?.phase==='globe'}
 size(){
  const w=$('world').clientWidth,h=$('world').clientHeight
  if(!w||!h)return
  this.width=w;this.height=h
  this.replayFrames.reset()
  const scale=this.scale=displayScale(w,h,this.resolution)
  if(this.widget){
   this.widget.resolutionScale=scale
   this.widget.resize()
  }
  this.aircraft.resize(w,h,scale)
  this.overview?.resize()
 }
 destroy(){
  this.disposed=true
  this.listeners.abort()
  window.removeEventListener('resize',this.resized)
  this.cancel()
  if(this.widget){
   const gl=this.scene.canvas.getContext('webgl2')
   this.widget.destroy()
   gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }else{
   this.overview?.disconnect()
   this.scene?.dispose()
  }
  const renderer=this.aircraft?.renderer
  renderer?.dispose()
  renderer?.forceContextLoss()
  const canvas=$('airframe')
  canvas.replaceWith(canvas.cloneNode(false))
  $('earth').replaceChildren()
  $('landmarks').replaceChildren()
  $('credits').replaceChildren()
  $('showOverview').disabled=false
 }
 prepareAircraft(){
  const {aircraft:air,overview,atmo:{shadow}}=this
  return air.prepare({compile(){
   air.prepareSky()
   shadow.prepare(air)
   // The main scene also contains hidden traffic with its own render pass.
   air.renderer.compile(air.pivot,air.camera,air.scene)
   if(overview?.toggle.checked){
    const {target,camera}=overview.marker
    compileTarget(air.renderer,target,air.pivot,camera,air.scene)
   }
  }})
 }
 async load(f,id,transfer,initial,{sample,valid,minimal,onModel}){
  this.transfer=transfer
  this.approach=new Approach()
  this.followStart=undefined
  this.turnTime=-Infinity
  this.turnWindow.reset()
  const ticket=++this.ticket
  await this.init()
  if(ticket!==this.ticket||!valid())return false
  if(this.contextLost)throw Error('WebGL context lost')
  this.pose('front',true)
  this.overview?.setRadiusScale(initial?.globeScale)
  if(this.globeOnly&&this.overview&&this.engine!=='cesium'){
   this.overview.toggle.checked=true
   this.overview.restore.hidden=true
  }
  this.nearby.enabled=$('nearby').checked=initial?.nearby??$('nearby').checked
  this.names.enabled=$('names3d').checked=initial?.names??$('names3d').checked
  if(initial){
   this.cam={...initial.cam};this.target={...initial.cam}
   this.atmo.enabled=$('clouds').checked=initial.clouds
   this.atmo.water.enabled=$('water').checked=initial.water
   this.atmo.lighting=initial.lighting
   this.mode=initial.scenery??this.mode
  }
  this.probe.clear();this.probe.request(f)
  this.atmo.load(f,true,this.replay)
  this.ready=false
  const aircraft=loadExterior(this.aircraft,f,id,this.library,valid).then(async chosen=>{
   if(!chosen||!valid())return false
   if(initial&&!initial.paint)this.aircraft.toggle(false)
   const ready=await this.prepareAircraft()
   if(!valid()||ticket!==this.ticket)return false
   if(!ready)throw Error('WebGL context lost')
   onModel?.(chosen)
   return true
  })
  const scenery=this.scenery(this.mode).catch(async e=>{
   if(ticket!==this.ticket||this.mode!=='photo')throw e
   return this.scenery('terrain','Google 3D unavailable. Showing terrain.')
  })
  // The georeferenced overhead camera is independent of the model. Start
  // rendering it as soon as the tileset opens, even on a slow mesh load.
  const ground=scenery.then(()=>{
   if(valid()&&!minimal)return this.prepare(sample,valid,false)
  })
  const [ok]=await Promise.all([aircraft,ground])
  if(ok&&ticket===this.ticket&&initial){
   this.wheel.restore(initial.anchor,this.aircraft.span)
   if(initial.focus&&Math.hypot(...initial.focus)<this.aircraft.span*.76){
    this.focusPoint=new Vector3(...initial.focus)
    this.power=initial.power
    $('inspectTitle').textContent='Show whole aircraft';$('inspect').setAttribute('aria-pressed','true')
   }
  }
  if(ok&&valid()&&minimal)await this.prepare(sample,valid,true)
  return ok&&ticket===this.ticket
 }
 clearFocus(snap=false){
  this.focusPoint=null;this.power=1;this.picking=false
  $('orbit').classList.remove('select-detail')
  $('inspectTitle').textContent='Inspect exterior'
  $('inspect').setAttribute('aria-pressed','false')
  if(snap){this.aim.set(0,0,0);this.magnification=1}
 }
 inspect(){
  if(this.focusPoint||this.picking){
   if(this.focusPoint){this.target.z=Math.max(1,this.target.z);this.wheel.reset()}
   this.clearFocus();this.notice('');return
  }
  this.picking=true
  $('orbit').classList.add('select-detail')
  $('inspectTitle').textContent='Cancel inspection'
  $('inspect').setAttribute('aria-pressed','true')
  this.notice('Pick a point on the aircraft',4500)
 }
 chooseDetail(x,y){
  const spot=this.aircraft.pick(x/this.width*2-1,1-y/this.height*2)
  if(!spot){this.notice('Pick a point on the aircraft');return}
  this.picking=false;this.focusPoint=spot;this.power=Math.min(6,detailLimit(this.target.z))
  $('orbit').classList.remove('select-detail')
  $('inspectTitle').textContent='Show whole aircraft'
  this.notice(matchMedia('(pointer:coarse)').matches?'Pinch to zoom · Tap the camera for other views':'Scroll to zoom · Shift-drag to pan · Double-click to reset',3300)
 }
 pose(name,snap=false){
  this.wheel.reset()
  this.clearFocus(snap)
  const [a,e,z]=presets[name]
  this.target={a,e,z}
  if(snap)this.cam={...this.target}
 }
 controls(){
  const el=$('orbit')
  const on=(type,handler,options)=>el.addEventListener(type,handler,{...options,signal:this.listeners.signal})
  const fingers=new Map()
  const gap=()=>{const [a,b]=[...fingers.values()];return Math.hypot(a.x-b.x,a.y-b.y)}
  const zoom=(factor,mouse)=>{
   if(this.focusPoint){
    this.power=clamp(this.power/factor,1,detailLimit(this.target.z))
    if(this.power===1&&factor>1){
     this.wheel.reset()
     if(this.target.z<1)this.wheel.point=this.focusPoint
     this.clearFocus()
    }
   }else{
    const before=this.target.z
    this.target.z=clamp(before*factor,1/maxZoom,7)
    this.wheel.adjust(this.aircraft,1/before,1/this.target.z,mouse)
   }
  }
  const rotate=(a,e)=>{this.target.a+=a*.32;this.target.e=clamp(this.target.e+e*.22,-32,88)}
  let first
  on('pointerdown',e=>{
   el.setPointerCapture(e.pointerId);fingers.set(e.pointerId,e)
   this.panning=!!(e.pointerType==='mouse'&&e.shiftKey&&fingers.size===1&&!this.picking&&(this.focusPoint||this.target.z<1))
   first=fingers.size===1&&!this.panning?[e.clientX,e.clientY]:null
  })
  on('pointerup',e=>{
   if(!this.picking||!first||Math.hypot(e.clientX-first[0],e.clientY-first[1])>5)return
   this.chooseDetail(e.clientX,e.clientY)
  })
  on('pointermove',e=>{
   const last=fingers.get(e.pointerId);if(!last)return
   if(fingers.size>1){let g=gap();fingers.set(e.pointerId,e);if(g>0&&gap()>0)zoom(g/gap())}
   else if(this.panning){
    const anchor=panAnchor(this.aircraft,this.focusPoint||this.wheel.point,e.x-last.x,e.y-last.y,this.height)
    this.wheel.time=-Infinity
    if(this.focusPoint)this.focusPoint=anchor
    else this.wheel.point=anchor
    this.aim.copy(anchor);fingers.set(e.pointerId,e)
   }else{rotate(...orbitDelta(e.x-last.x,e.y-last.y,e.pointerType));fingers.set(e.pointerId,e)}
  })
  for(let event of ['pointerup','pointercancel','lostpointercapture'])on(event,e=>{if(fingers.delete(e.pointerId))this.panning=false})
  on('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY*(e.deltaMode===1?12:e.deltaMode===2?this.height:1)*.0012,-.25,.25)),e)},{passive:false})
  on('keydown',e=>{
   const direction=arrowDelta(e.key)
   if(direction){e.preventDefault();rotate(direction[0]*28,direction[1]*30);return}
   const actions={'+':()=>zoom(.88),'=':()=>zoom(.88),'-':()=>zoom(1.13)}
   if(actions[e.key]){e.preventDefault();actions[e.key]()}
  })
  on('dblclick',()=>{this.pose('front');this.notice('')})
 }
}
