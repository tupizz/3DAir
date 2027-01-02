import {Frustum,Sphere,Vector3} from 'three'
import {ecef,rad,radius,terrainCeiling,tileId,unproject} from './geodesy.js'

function describe(x,y,z,parent){
 const {lat,lon}=unproject({x:x+.5,y:y+.5,z})
 const width=2*Math.PI*radius*Math.cos(lat*rad)*2**-z
 const normal=new Vector3(Math.cos(lat*rad)*Math.cos(lon*rad),Math.cos(lat*rad)*Math.sin(lon*rad),Math.sin(lat*rad))
 const east=new Vector3(-Math.sin(lon*rad),Math.cos(lon*rad),0)
 const north=new Vector3().crossVectors(normal,east)
 const center=ecef(lat,lon)
 const tile={x,y,z,width,lat,lon,parent,normal,east,north,center}
 tile.id=tileId(tile)
 tile.geometricError=width/256
 tile.boundingSphere=new Sphere(center,.78*width)
 return tile
}

// Keep selection and residency separate. Each camera walks its own set of
// visible children. Both resolve to the same tile identities.
export class Coverage{
 constructor(){
  this.tiles=new Map()
  this.frame=0
 }
 select({view,height,ground,minZoom=6,maxZoom=()=>16,threshold=460,disk=0,rangeLimit=Infinity,buildings=false}){
  const leaves=[],branches=[]
  const frustum=new Frustum().setFromProjectionMatrix(view.clip)
  const tangent=Math.tan(view.fovy*.5)
  const resolution=height/(2*tangent)
  const delta=new Vector3(),box=new Sphere()
  const stamp=++this.frame
  // Start at 1 and append a base-four digit per child. The leading 1
  // keeps levels distinct. JS numbers are exact through z26 (imagery
  // stops at z18). Build the public XYZ string only when creating a tile.
  const visit=(x,y,z,path,parent,survey)=>{
   const id=z<=26?path:tileId({x,y,z})
   let tile=this.tiles.get(id)
   if(!tile)this.tiles.set(id,tile=describe(x,y,z,parent))
   tile.parent=parent
   tile.used=stamp
   const {center,width,normal,east,north}=tile
   // A valley floor or a missing clearance fix cannot put an upper
   // bound on the next ridge. Use the closest measured ancestor. Before
   // the first survey allow the full relief, but qualify uncertain views
   // with a coarse cell before requesting any street-level detail.
   const measured=tile.low!=null&&tile.high!=null
   if(measured)survey=tile
   const margin=survey?Math.max(8,Math.min(survey.width/40,(survey.high-survey.low)*.5)):0
   const low=survey?survey.low-margin:-500
   const top=survey?survey.high+margin:terrainCeiling
   const high=top+(buildings?550:0)
   let probe=false
   const mid=(low+high)/2
   box.center.copy(center).addScaledVector(normal,mid)
   box.radius=Math.hypot(width*(z<6?1.1:.75),(high-low)*.5)+width*width/(4*radius)
   if(z>=4&&!frustum.intersectsSphere(box))return
   delta.subVectors(view.eye,center)
   const altitude=delta.dot(normal)
   // A sphere alone admits the far corners of a wide, downward
   // frustum. Test the actual footprint on each tangent axis too.
   const half=width*(.505+2*2**-z)
   const vertical=(high-low)/2+width*width/(4*radius)
   const horizontal=Math.hypot(Math.max(0,Math.abs(delta.dot(east))-half),
    Math.max(0,Math.abs(delta.dot(north))-half))
   if(z>=5){
    if(horizontal>rangeLimit||disk&&horizontal>disk*1.01)return
    const rise=view.direction.dot(normal)-tangent*(Math.abs(view.up.dot(normal))+view.aspect*Math.abs(view.right.dot(normal)))
    if(rise>=0&&altitude>high)return
    if(!survey&&rise>=0&&altitude>ground)probe=true
    for(const plane of frustum.planes){
     const n=plane.normal
     const dot=n.dot(normal)
     const extent=half*(Math.abs(n.dot(east))+Math.abs(n.dot(north)))+vertical*Math.abs(dot)
     const inside=plane.distanceToPoint(box.center)+extent
     if(inside<0)return
     if(!survey&&z>=12){
      const assumed=dot>0?ground+width*.4+260:ground-width*.4-200
      if(inside<dot*((dot>0?top:low)-assumed))probe=true
     }
    }
   }
   const range=Math.hypot(horizontal,altitude-(survey?mid:ground))
   const pixels=resolution*width/Math.max(60,range)
   const node={tile,range,pixels}
   if(z<minZoom||pixels>threshold&&(!probe||z<12)&&z<maxZoom(tile,pixels/threshold)){
    const children=[]
    for(let i=0;i<4;i++){
     const child=visit(2*x+i%2,2*y+(i>>1),z+1,4*path+i,tile,survey)
     if(child)children.push(child)
    }
    if(!children.length)return
    node.children=children
    if(z>=6)branches.push(node)
   }else leaves.push(tile)
   return node
  }
  const root=visit(0,0,0,1,null)
  const roots=root?[root]:[]
  // Drop unused spatial metadata as the aircraft moves. The owner keeps
  // resident identities alive long enough to measure actual reuse.
  if(stamp%90===0)for(const [id,t] of this.tiles){
   // A z14 city block can outlive its visit even when local imagery
   // stops at z13. Its resident layers still use this identity.
   if(stamp-t.used>180&&!t.resident&&!t.structure?.resident&&!t.stand?.resident)this.tiles.delete(id)
  }
  return {roots,leaves,branches,threshold}
 }
}

// Inherit the closest available source down each visible branch. Compress
// adjacent regions using the same source into one draw. Never cover a
// ready street with its entire coarse parent because a neighbour is late.
export function resolveCoverage(plan,loaded){
 const regions=[],patches=new Map(),selection=[]
 const resolve=(node,ancestor)=>{
  const source=loaded(node.tile)?node.tile:ancestor
  if(node.children){
   const start=regions.length
   let whole=true
   for(const child of node.children)if(resolve(child,source)!==source)whole=false
   if(!whole)return false
   regions.length=start
  }
  regions.push({source,region:node.tile})
  return source
 }
 for(const root of plan.roots)resolve(root,null)
 let covered=true
 for(const {source,region} of regions){
  if(!source){covered=false;continue}
  if(source===region)selection.push(source)
  else{
   if(!patches.has(source)){
    patches.set(source,[])
    selection.push(source)
   }
   patches.get(source).push(region)
  }
 }
 return {selection,patches,covered}
}
