import {FlightView} from '../flight-view.js'
import {NearbyTraffic} from './nearby.js'
import {TerrainLabels} from '../landmarks.js'
import {PerspectiveCamera,Vector3} from 'three'
import {ecef,localFrame,viewInSpace} from '../earth/geodesy.js'
import {OpenSurface} from '../earth/open.js'
import {EarthRenderer} from '../earth/composite.js'
import {releaseGraphics} from '../earth/graphics.js'
import {Credits} from '../earth/credits.js'
import {lens} from '../view.js'
import {EarthService} from '../earth/service.js'
import {TerrainProbe,interpolateElevation,sceneHeight,groundLevel} from './clearance.js'
import {Atmosphere} from './atmosphere.js'
import {Aircraft} from '../aircraft.js'
import {clamp,diff,ease} from '../motion.js'
import {GroundView,updateDetail,terrainSamples} from './streaming.js'
import {tileTarget} from '../scenery-memory.js'
import {OverheadView} from './overhead.js'
import {ReplayFrames} from './render-demand.js'
import {FlightRecovery} from '../flight-recovery.js'
const $=id=>document.getElementById(id)
const deg=Math.PI/180
export class FlightWorld extends FlightView{
 constructor(config,notice,library,flight){
  super(config,notice,library,'open',ReplayFrames)
  this.recovery=new FlightRecovery(flight)
  this.mode='terrain'
  this.detail={}
 }
 get lost(){return !!this.contextLost||!!this.recovery.pending}
 revealGround(){
  this.replayFrames.reset()
  this.recentViews.reset()
 }
 createRenderer(renderer){return new EarthRenderer(renderer,this.atmo)}
 createSurface(options){return new OpenSurface(this.service,options)}
 async init(){
  if(this.scene)return
  this.aircraft=new Aircraft($('airframe'))
  this.camera=new PerspectiveCamera(33,1,.5,240000)
  this.service=new EarthService()
  this.nearby=new NearbyTraffic(this,this.library)
  this.atmo=new Atmosphere(this.nearby.uniforms)
  this.scene=this.createRenderer(this.aircraft.renderer)
  this.credits=new Credits($('credits'))
  this.names=new TerrainLabels(this)
  this.probe=new TerrainProbe(this.service)
  try{this.overview=new OverheadView(this)}
  catch{$('showOverview').checked=false;$('showOverview').disabled=true}
  this.scene.canvas.addEventListener('webglcontextlost',event=>{
   if(this.disposed)return
   event.preventDefault()
   this.contextLost=true
   try{
    this.suspend()
    releaseGraphics(this)
   }catch{
    this.recovery.cancel()
    this.recovery.interrupted()
    return
   }
   this.recovery.lose()
   if(this.recovery.pending)this.notice('Graphics paused. Waiting for the GPU.',0)
  })
  this.scene.canvas.addEventListener('webglcontextrestored',async()=>{
   if(this.disposed)return
   this.contextLost=false
   const ready=await this.recovery.restore(()=>{
    if(this.overview)this.overview.captured=0
    this.replayFrames.reset()
    this.size()
    return this.prepareAircraft()
   })
   if(ready)this.notice('')
  })
  this.size()
 }
 labelPosition({lat,lon,z}){return ecef(lat,lon,z)}
 labelHeights(points,signal){return this.service.sample(points.map(({lat,lon})=>({lat,lon})),signal)}
 labelProjection(){return this.view.clip.elements}
 suspend(){
  this.surface?.suspend()
  this.probe?.suspend()
  this.atmo?.night.stop()
  this.atmo?.water.stop()
  this.replayFrames.reset()
 }
 async scenery(){
  const seq=++this.seq
  await this.init()
  if(this.seq!==seq||this.disposed)return
  this.surface?.dispose()
  this.surface=this.createSurface({
   loaded:tile=>{
    this.activity?.loaded(tile)
    if(this.overview?.active)this.globePressure.load(tile,performance.now())
   },
   unloaded:tile=>{
    this.overview?.reuse.evict(tile)
    if(this.overview?.active)this.globePressure.unload(tile,performance.now())
    this.activity?.unload(tile)
   }
  })
  this.mode='terrain'
  this.onScenery?.(this.mode)
  this.overview?.hide()
  this.overview?.reuse.reset()
  this.recentViews.reset()
  this.globePressure.reset()
  this.replayFrames.reset()
  this.ready=true
 }
 cancel(){
  this.recovery.cancel()
  this.ticket++;this.seq++;this.ready=false
  this.last=null;this.entrance=null
  this.replayFrames.reset()
  this.wheel.reset();this.panning=false
  this.clearFocus(true)
  this.atmo?.stop()
  this.surface?.dispose();this.surface=null
  this.service?.dispose()
  this.scene?.release()
  this.names?.clear()
  this.nearby?.clear()
  this.overview?.hide()
  this.overview?.reuse.reset()
  this.recentViews.reset()
  this.globePressure.reset()
  this.probe?.clear()
  this.aircraft?.clear()
 }
 async prepare(sample,valid,minimal){
  if(this.globeOnly)return
  // Refine the actual target beneath the opaque, moving 2D layer.
  // Never fade away from a usable map into an uninitialized WebGL canvas.
  const start=performance.now()
  let frames=0
  const entry=this.entrance=new GroundView()
  while(valid()&&this.ready){
   const flight=sample()
   this.draw(flight,minimal?1:0)
   frames++
   const ms=performance.now()-start
   const loaded=entry.ready(this.surface.settled,ms)
   if(frames>=3&&(loaded||ms>7300))break
   await new Promise(resolve=>requestAnimationFrame(resolve))
  }
  if(this.entrance===entry)this.entrance=null
 }
 draw(f,progress=1,moving=false,paused=false){
  const {scene:s,aircraft:plane,cam:c,surface:layer,overview:o}=this
  const showAircraft=plane.body&&!plane.preparing
  if(!this.ready||this.lost||document.hidden||progress!==0&&!showAircraft)return
  const now=performance.now(),dt=clamp((now-this.newFrame)/1000,.001,.2)
  this.newFrame=now
  const alpha=1-Math.exp(-11*dt)
  if(Math.abs(diff(c.a,this.target.a))>1.3||Math.abs(c.e-this.target.e)>1.3)this.turnTime=now
  c.a+=diff(c.a,this.target.a)*alpha;c.e+=(this.target.e-c.e)*alpha;c.z+=(this.target.z-c.z)*alpha
  // End the numerical tail of camera easing, including when returning
  // to an exact zero where multiplying by a fraction never quite lands.
  if(Math.abs(diff(c.a,this.target.a))<1e-8)c.a=this.target.a
  if(Math.abs(c.e-this.target.e)<1e-8)c.e=this.target.e
  if(Math.abs(c.z-this.target.z)<1e-11)c.z=this.target.z
  const ratio=this.width/this.height
  const endFov=ratio<1?47:33
  const span=plane.span||1
  const optics=lens(c.z)
  const range=span/(2*Math.tan(endFov*deg/2)*Math.min(.97,ratio*.72))*optics.radius
  const t=ease(progress)
  this.probe.request(f,this.atmo.base*1000)
  const surface=interpolateElevation(this.probe.surface,f)??this.surface?.sample?.(f)
  const ground=this.probe.contactHeight(f,groundLevel(f,surface),this.surface,now)
  const {alt,agl,limited}=sceneHeight(f,ground,plane.groundOffset)
  const entry=this.transfer?.range||2720
  const above=Math.max(0,agl??alt)
  const samples=terrainSamples(this.scale,moving,this.fullEdges)
  s.resize(samples)
  if(!this.entrance)this.followStart??=now
  const startFov=this.transfer?clamp(2*Math.atan(this.transfer.footprint/(2*(entry+above)))/deg,1.6,58):endFov
  plane.align(f)
  const follow=ease(clamp((progress-.65)/.35,0,1))
  const targetPoint=new Vector3()
  const focus=this.focusPoint||this.wheel.point
  if(focus)targetPoint.copy(focus).multiplyScalar(follow)
  const focusBlend=1-Math.exp(-7*dt)
  this.aim.lerp(targetPoint,this.focusPoint?focusBlend:alpha)
  if(this.aim.distanceToSquared(targetPoint)<1e-18)this.aim.copy(targetPoint)
  const power=1+(this.power*optics.power-1)*follow
  this.magnification=Math.abs(this.magnification-power)<1e-10?power:
   Math.exp(Math.log(this.magnification)+(Math.log(power)-Math.log(this.magnification))*focusBlend)
  const nominal=endFov+(startFov-endFov)*(1-ease(clamp(progress*1.48,0,1)))
  const fov=2*Math.atan(Math.tan(nominal*deg/2)/this.magnification)/deg
  const distance=progress===0?entry:range*Math.pow(entry/range,1-t)
  const angles=this.approach.angles(progress,f.heading+c.a,c.e)
  const bearing=angles.bearing*deg,elev=angles.elevation*deg
  const offset=new Vector3(distance*Math.sin(bearing)*Math.cos(elev),distance*Math.sin(elev),-distance*Math.cos(bearing)*Math.cos(elev))
  if(Number.isFinite(ground))offset.y=Math.max(offset.y,ground+12-alt)
  const frame=localFrame(f,alt)
  const aim=this.aim.clone().applyQuaternion(plane.pivot.quaternion)
  const camera=this.camera
  camera.position.copy(offset)
  camera.lookAt(aim)
  camera.aspect=ratio
  camera.fov=fov
  camera.far=clamp(Math.sqrt(12756000*Math.max(0,above+offset.y))+22000,60000,240000)
  camera.updateProjectionMatrix()
  const view=this.view=viewInSpace(camera,frame)
  const age=(now-(this.followStart??now))/1000,turnAge=(now-this.turnTime)/1000
  const tracking=!this.globeOnly&&progress===1
  const familiar=tracking&&age>4.9&&above<1720?this.recentViews.overlap(view,above,now,turnAge):0
  this.globePressure.update(now,layer,this.tileBudget,o?.active&&!this.activity?.hold,frame.center,o?.span)
  const wide=o?.active&&o.radiusScale>1
  const budget=tileTarget(this.tileBudget,Math.min(turnAge,(now-this.globePressure.boost)/1000),(now-this.recentViews.orbit)/1000,wide)
  updateDetail(this.detail,above,this.height,this.entrance?0:progress,moving,age,c.e,turnAge,familiar)
  const lighting=this.atmo.update(f,alt,offset,this.replay?f.at:Date.now())
  const clock=this.replay?f.at:now
  const frozen=paused&&this.replay&&progress===1&&!this.entrance
  if(!frozen)this.replayFrames.reset()
  const exterior=!frozen||this.replayFrames.drawExterior(plane,clock,agl,offset,aim,fov,lighting)
  if(showAircraft){
   if(exterior){
    plane.illuminate(lighting,clock)
    plane.animate(f,agl,clock,lighting.day)
   }
   if(!this.globeOnly&&!this.entrance)this.atmo.shadow.update(plane,offset,lighting,agl)
  }
  o?.follow(f,frame,above,alt-above,progress)
  s.requestRenderMode=frozen&&!this.replayFrames.drawGround(this,clock,exterior,now)
  if(!s.requestRenderMode){
   const remaining=Math.max(Math.abs(diff(c.a,this.target.a)),Math.abs(c.e-this.target.e))
   const crossing=tracking&&this.turnWindow.crossing(now,remaining,familiar)
   layer.update({frame,view:this.globeOnly?null:view,inset:o?.active?o.view:null,
    height:this.height,ground:alt-above,agl:above,radius:o?.radius,detail:o?.detail,
    scale:o?.radiusScale,budget,progress,now,hold:crossing||!!this.activity?.hold,
    quality:this.detail})
   this.activity?.begin(o?.active)
   this.entrance?.begin(view)
   for(const tile of layer.selection){
    this.entrance?.observe(tile)
    o?.reuse.seen(tile,false)
    this.activity?.visible(tile,false,0)
   }
   o?.prepare(layer)
   if(showAircraft&&!this.globeOnly){
    plane.camera.fov=fov
    plane.camera.position.copy(offset)
    plane.camera.lookAt(aim)
    plane.camera.updateProjectionMatrix()
   }
   this.contacts=this.globeOnly?[]:this.nearby.update(f,frame,clock,progress)
   s.draw(layer,this.globeOnly?null:view,o,alt,()=>{
    if(showAircraft)plane.render(offset,fov,aim)
   })
   if(o?.active&&o.redraw)for(const tile of o.visible){
    o.reuse.seen(tile,true)
    this.activity?.visible(tile,true,o.stats.draws)
   }
   this.activity?.end(o?.stats.draws)
   this.credits.update(layer,this.atmo)
  }
  const apparent=span*this.height/(2*distance*Math.tan(fov*deg/2))
  this.last={apparent,angle:f.track-bearing/deg+180,distance,alt,ground,agl,limited,cameraHeight:alt+offset.y,progress,mode:this.mode}
  if(!this.globeOnly)this.names.update(f,this.last,this.contacts)
 }
}
