import {
 BufferAttribute,BufferGeometry,Mesh,ShaderMaterial,Texture,Vector3
} from 'three'
import {gridLayout} from './topography.js'

// Carry eye distance through rasterization, then encode logarithmic depth
// per fragment. The atmosphere decodes exactly the same distance in metres.
const vertex=`
varying vec2 tileUv;
varying vec3 eyePoint;
#ifdef STRUCTURES
 attribute vec2 wall;
 attribute vec4 paint;
 varying vec2 wallPosition;
 varying vec4 buildingColor;
#else
 attribute vec2 slope;
 uniform vec3 sunEye;
 varying float relief;
#endif
void main(){
 tileUv=uv;
 eyePoint=(modelViewMatrix*vec4(position,1.)).xyz;
 gl_Position=projectionMatrix*vec4(eyePoint,1.);
 #ifdef STRUCTURES
  wallPosition=wall;
  buildingColor=paint;
 #else
  // Preserve the exposure of flat ground, including the open sea.
  // The mapping from east, north, up to the flight frame is X, -Z, Y.
  vec3 n=vec3(slope.x,sqrt(max(0.,1.-dot(slope,slope))),-slope.y);
  float up=dot(viewMatrix[1].xyz,sunEye);
  float facing=dot(mat3(viewMatrix)*n,sunEye);
  float change=max(0.,facing)-max(0.,up);
  // Retain the shape of shallow ridges without putting a second deep
  // shadow across an already shaded cliff in the photograph.
  relief=change/(1.+1.65*abs(change))*smoothstep(-.02,.14,up);
 #endif
}
`

const fragment=`
uniform sampler2D ortho;
uniform vec3 crop;
uniform float logFar;
uniform highp sampler2DShadow cityDepth;
uniform vec3 citySettings;
uniform mat4 cityMatrix;
varying vec2 tileUv;
varying vec3 eyePoint;
#ifndef STRUCTURES
 varying float relief;
#else
 uniform vec3 sunEye;
 uniform mat4 skylineMatrix;
 uniform highp sampler2DShadow skylineDepth;
 uniform float skylineWeight;
 varying vec2 wallPosition;
 varying vec4 buildingColor;

// Sample the local height field along the reflected ray. The footprint
// widens with distance, so a rough facade sees silhouettes rather than
// isolated roof pixels. Stop at street level or the edge of the district.
float obstruction(vec3 normal,vec3 ray){
 vec3 start=(skylineMatrix*vec4(eyePoint+normal*4.8,1.)).xyz;
 vec3 stepRay=mat3(skylineMatrix)*ray;
 float t=10.,shade=0.;
 for(int i=0;i<9;i++){
  vec3 samplePoint=start+t*stepRay;
  float border=max(abs(samplePoint.x-.5),abs(samplePoint.y-.5));
  if(border>.5||samplePoint.z>.513)break;
  float coverage=1.-texture(skylineDepth,samplePoint-vec3(0.,0.,.0016));
  if(coverage>0.){
   float spread=min(.0016,.00035+.000005*t);
   float upper=1.-texture(skylineDepth,samplePoint-vec3(spread,-spread,.004+.000015*t));
   float weight=(1.-smoothstep(.4,.5,border))*(1.-smoothstep(90.,520.,t));
   shade=max(shade,(.55*coverage+.45*upper)*weight);
   if(shade>.98)break;
  }
  t*=1.56;
 }
 return shade;
}

// The view matrix maps east, up and south into eye space. Reflect the
// line of sight before choosing a sky colour. Diffuse shadowing belongs
// to the opaque frame, not to the image of the sky in the glass.
vec3 glazed(vec3 normal,float seed,float room,float noise,float resolved,bool curtain,bool tower){
 vec3 incoming=normalize(eyePoint);
 vec3 ray=reflect(incoming,normal);
 float rise=dot(ray,viewMatrix[1].xyz);
 float grazing=pow(clamp(1.+dot(incoming,normal),0.,1.),5.);
 float solar=max(0.,dot(ray,sunEye));
 vec3 horizon=mix(vec3(.74,.85,.92),vec3(1.,.925,.79),pow(solar,5.)*.66);
 vec3 sky=mix(horizon,vec3(.22,.49,.78),smoothstep(.0,.75,rise));
 vec3 street=mix(vec3(.27,.30,.32),vec3(.51,.565,.61),smoothstep(-.64,.02,rise));
 vec3 env=mix(street,sky,smoothstep(-.19,.08,rise));
 if(tower&&skylineWeight>0.&&-eyePoint.z<1850.){
  float nearby=skylineWeight*obstruction(normal,ray)*(1.-smoothstep(1100.,1850.,-eyePoint.z));
  env=mix(env,street*(.51+.24*seed),.68*nearby);
 }
 float luminance=max(.12,dot(buildingColor.rgb,vec3(.213,.715,.072)));
 vec3 tint=clamp(buildingColor.rgb/luminance,vec3(.69),vec3(1.29));
 env*=mix(vec3(.98),tint,curtain?.65:.18);
 vec3 roomColor=mix(vec3(.122,.15,.16),vec3(.47,.49,.46),room);
 roomColor+=vec3(.12,.10,.075)*smoothstep(.69,.73,noise)*resolved;
 float reflectivity=mix(curtain?.66+.17*seed:.38+.19*seed,1.,grazing);
 float glint=pow(solar,205.)*(.23+.30*seed)*max(0.,dot(normal,sunEye));
 return mix(roomColor,env,reflectivity)+glint*vec3(1.,.92,.76);
}
#endif
void main(){
 vec3 rgb=texture2D(ortho,crop.xy+tileUv*crop.z).rgb;
 float light=0.;
 #ifdef STRUCTURES
  // Adjacent vector tiles may carry a small buffer of the same polygon.
  if(any(lessThan(tileUv,vec2(0.)))||any(greaterThan(tileUv,vec2(1.))))discard;
  vec3 normal=normalize(cross(dFdx(eyePoint),dFdy(eyePoint)));
  float sun=max(0.,dot(normal,sunEye));
  if(wallPosition.y<0.){
   // Keep the real roof image and shade measured slopes. A vertical
   // gable closes the end with the facade finish, not the roof photo.
   rgb=wallPosition.y< -1.5?buildingColor.rgb*(.62+.55*sun):
    mix(rgb,buildingColor.rgb,.09)*(.8+.29*sun);
  }else{
   float style=buildingColor.a*(255./32.);
   float seed=fract(style);
   int kind=int(floor(style+.001));
   bool industrial=kind==1;
   bool tower=kind==3||kind==5;
   vec2 meters=wallPosition-vec2(0.,8.);
   vec2 period=vec2(industrial?5.+1.8*seed:tower?1.7+.63*seed:2.55+seed,3.2);
   vec2 cell=meters/period;
   vec2 grid=abs(fract(cell)-.5);
   vec2 span=max(fwidth(cell),vec2(.005));
   float footprint=max(span.x,span.y);
   float resolved=1.-smoothstep(.25,1.1,footprint);
   float noise=fract(sin(dot(floor(cell),vec2(25.29,38.35))+17.2*seed)*8513.7);
   vec3 plaster=buildingColor.rgb*(.9+.17*seed);
   vec3 paneColor;
   vec2 size=tower?vec2(.414,kind==5?.464:.35):vec2(.212,.264);
   if(industrial){
    // Inferred corrugation, dock doors, seals and raised curb. Filter the
    // ribs by their screen footprint rather than aliasing in a fly-by.
    float rib=cos(meters.x*19.)*(1.-smoothstep(.08,.32,span.x*period.x));
    plaster*=.97+.035*rib-.17*(1.-smoothstep(.004,.018+span.x,grid.x));
    size=vec2(.278,.285);
    grid.y=abs(cell.y-.315);
    paneColor=plaster*(.56+.22*seed+.055*cos(meters.y*15.));
   }
   vec2 pane=1.-smoothstep(size-.5*span,size+.5*span,grid);
   vec2 rim=1.-smoothstep(size+.014-.5*span,size+.045+.5*span,grid);
   float glass=mix(4.*size.x*size.y,pane.x*pane.y,resolved);
   float reveal=max(0.,rim.x*rim.y-pane.x*pane.y)*resolved;
   if(industrial){
    float dock=step(.38,noise)*(1.-smoothstep(.65,.76,cell.y));
    glass*=dock;
    reveal*=dock*1.6;
   }else{
    // The sun-facing jamb and sill catch light, even on dark façades.
    float sill=1.-smoothstep(.005,.04+span.y,abs(fract(cell.y)-.212));
    plaster+=vec3(.11,.102,.085)*sill*pane.x*resolved;
    float band=fract(sin(dot(floor(cell*vec2(.19,1.)),vec2(7.2,29.3))+seed)*493.7);
    float room=mix(.29,.59*band+.41*noise,resolved);
    paneColor=glazed(normal,seed,room,noise,resolved,kind==5,tower);
    if(kind==5)plaster=mix(plaster,paneColor,.61);
   }
   rgb=mix(plaster*(.69+.51*sun),paneColor*(industrial?.68+.51*sun:1.),glass);
   rgb*=1.-.43*reveal;
   rgb*=.63+.37*smoothstep(-.5,industrial?1.45:6.,meters.y);
   light=glass*step(industrial?.96:.78,noise)*(1.-smoothstep(1200.,5700.,-eyePoint.z));
  }
 #else
  // Aerial photographs already contain lighting. Apply only the
  // difference from level ground, with cooler shade on the far side.
  rgb*=1.+vec3(.73,.67,.56)*relief;
 #endif
 // Sample the same filtered, directional shadow in both views. Fade
 // within the outer ring before the boundary of the local depth map.
 if(citySettings.z>0.){
  vec3 st=(cityMatrix*vec4(eyePoint,1.)).xyz;
  float border=max(abs(st.x-.5),abs(st.y-.5));
  if(border<.5&&st.z>0.&&st.z<1.){
   st.z-=citySettings.y;
   vec2 offset=citySettings.x*vec2(.59,.24);
   float lit=texture(cityDepth,st+vec3(offset,0.))+texture(cityDepth,st-vec3(offset,0.));
   offset=vec2(-offset.y,offset.x);
   lit+=texture(cityDepth,st+vec3(offset,0.))+texture(cityDepth,st-vec3(offset,0.));
   float shade=citySettings.z*(1.-smoothstep(.37,.5,border))*(1.-lit*.25);
   rgb*=1.-vec3(1.,.91,.75)*shade;
  }
 }
 gl_FragDepth=log2(1.-eyePoint.z)/logFar;
 gl_FragColor=vec4(rgb,light);
}
`

// Both cameras use one pair of immutable buffers per ground resolution.
// Three removes every attached attribute on geometry disposal. Only a
// geometry submitted to WebGL has that listener, so the last drawn tile
// must release the pair even if other tiles are still waiting to draw.
export class GroundLayouts{
 constructor(){
  this.sizes=new Map()
  this.bytes=0
 }
 acquire(n,geometry){
  let layout=this.sizes.get(n)
  if(!layout){
   const {uv,indices}=gridLayout(n)
   layout={uv:new BufferAttribute(uv,2),index:new BufferAttribute(indices,1),
    bytes:2*(uv.byteLength+indices.byteLength),users:0,uploaded:new Set()}
   this.sizes.set(n,layout)
   this.bytes+=layout.bytes
  }
  layout.users++
  geometry.attributes.position.onUpload(()=>layout.uploaded.add(geometry))
  return layout
 }
 release(n,geometry){
  const layout=this.sizes.get(n)
  layout.uploaded.delete(geometry)
  if(layout.uploaded.size){
   geometry.deleteAttribute('uv')
   geometry.setIndex(null)
  }
  layout.users--
  if(!layout.users){
   this.sizes.delete(n)
   this.bytes-=layout.bytes
  }
 }
 releaseGraphics(){
  for(const layout of this.sizes.values())layout.uploaded.clear()
 }
}

export function makeTile(data,structures,freight,layouts){
 const {image,positions,uv,indices,segments,color,wall,source,count=0,estimated=0}=data
 if(!image&&!count)return {bytes:0,dispose(){}}
 const geometry=new BufferGeometry()
 geometry.setAttribute('position',new BufferAttribute(positions,3))
 const layout=segments?layouts.acquire(segments,geometry):null
 geometry.setAttribute('uv',layout?.uv??new BufferAttribute(uv,2))
 geometry.setIndex(layout?.index??new BufferAttribute(indices,1))
 if(structures){
  geometry.setAttribute('wall',new BufferAttribute(wall,2))
  geometry.setAttribute('paint',new BufferAttribute(color,4,true))
 }else if(data.slope)geometry.setAttribute('slope',new BufferAttribute(data.slope,2,true))
 const map=image?new Texture(image):null
 if(map){
  map.flipY=false
  map.anisotropy=8
  map.needsUpdate=true
 }
 const crop=new Vector3().fromArray(data.crop??[0,0,1])
 const uniforms={cityMatrix:{value:null},cityDepth:{value:null},citySettings:{value:null},
  skylineMatrix:{value:null},skylineDepth:{value:null},skylineWeight:{value:0},
  ortho:{value:map},crop:{value:crop},logFar:{value:1},sunEye:{value:new Vector3()}}
 const material=new ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms,
  defines:structures?{STRUCTURES:1}:{},toneMapped:false})
 const mesh=new Mesh(geometry,material)
 mesh.position.copy(data.center)
 mesh.updateMatrix()
 mesh.matrixAutoUpdate=false
 // Coverage has already culled these tiles in Earth coordinates.
 mesh.frustumCulled=false
 const arrays=Object.values(geometry.attributes).reduce((sum,a)=>sum+a.array.byteLength,geometry.index.array.byteLength)
 const cargo=data.cargo?.count?freight.make(data.cargo):null
 const bytes=2*arrays-(layout?.bytes??0)+(cargo?.bytes??0)+(data.heights?.byteLength??0)+(map?Math.ceil(image.width*image.height*4*(1+4/3)):0)
 return {bytes,map,mesh,cargo,uniforms,crop,source,count,estimated,reflective:data.reflective,roofs:data.roofs,inferredRoofs:data.inferredRoofs,
  low:data.low,high:data.high,heights:data.heights,coarseElevation:data.coarseElevation,
  dispose(){
   cargo?.dispose()
   mesh.removeFromParent()
   if(layout)layouts.release(segments,geometry)
   geometry.dispose()
   material.dispose()
   map?.dispose()
   image?.close()
  }}
}
