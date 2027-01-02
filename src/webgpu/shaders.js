// The Open Scenery inputs are already in display space. Preserve the
// orthophoto and paint values without applying a second tone mapping pass.
export const surfaceShader=`
struct Frame {
 projection: mat4x4f,
 view: mat4x4f,
 sunLog: vec4f,
}
struct Model {
 modelView: mat4x4f,
 crop: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var filtering: sampler;
@group(1) @binding(0) var<uniform> model: Model;
@group(1) @binding(1) var ortho: texture_2d<f32>;

struct Vertex {
 @builtin(position) position: vec4f,
 @location(0) eye: vec3f,
 @location(1) uv: vec2f,
 @location(2) wall: vec2f,
 @location(3) paint: vec4f,
}
struct Pixel {
 @location(0) color: vec4f,
 @builtin(frag_depth) depth: f32,
}

fn project(local: vec3f, uv: vec2f, wall: vec2f, paint: vec4f) -> Vertex {
 let eye=model.modelView*vec4f(local,1);
 let p=frame.projection*eye;
 // The common flight camera has a WebGL clip interval.
 return Vertex(vec4f(p.xy,(p.z+p.w)*0.5,p.w),eye.xyz,uv,wall,paint);
}
@vertex fn land(@location(0) local: vec3f, @location(1) uv: vec2f, @location(2) packed: vec4f) -> Vertex {
 let slope=packed.xy;
 let n=vec3f(slope.x,sqrt(max(0.,1.-dot(slope,slope))),-slope.y);
 let up=dot(frame.view[1].xyz,frame.sunLog.xyz);
 let facing=dot((frame.view*vec4f(n,0)).xyz,frame.sunLog.xyz);
 let change=max(0.,facing)-max(0.,up);
 let relief=change/(1.+1.65*abs(change))*smoothstep(-.02,.14,up);
 return project(local,uv,vec2f(0),vec4f(1.+vec3f(.73,.67,.56)*relief,0.));
}
@vertex fn building(@location(0) local: vec3f, @location(1) uv: vec2f,
 @location(2) wall: vec2f, @location(3) paint: vec4f) -> Vertex {
 return project(local,uv,wall,paint);
}
fn finish(v: Vertex,rgb: vec3f,light: f32) -> Pixel {
 return Pixel(vec4f(rgb,light),log2(1.-v.eye.z)/frame.sunLog.w);
}
@fragment fn ground(v: Vertex) -> Pixel {
 let rgb=textureSample(ortho,filtering,model.crop.xy+v.uv*model.crop.z).rgb;
 return finish(v,rgb*v.paint.rgb,0.);
}
fn glazing(v:Vertex,n:vec3f,seed:f32,room:f32,noise:f32,resolved:f32,curtain:bool) -> vec3f {
 let incoming=normalize(v.eye);
 let ray=reflect(incoming,n);
 let rise=dot(ray,frame.view[1].xyz);
 let grazing=pow(clamp(1.+dot(incoming,n),0.,1.),5.);
 let solar=max(0.,dot(ray,frame.sunLog.xyz));
 let horizon=mix(vec3f(.74,.85,.92),vec3f(1.,.925,.79),pow(solar,5.)*.66);
 let sky=mix(horizon,vec3f(.22,.49,.78),smoothstep(.0,.75,rise));
 let street=mix(vec3f(.27,.30,.32),vec3f(.51,.565,.61),smoothstep(-.64,.02,rise));
 var environment=mix(street,sky,smoothstep(-.19,.08,rise));
 let luminance=max(.12,dot(v.paint.rgb,vec3f(.213,.715,.072)));
 let tint=clamp(v.paint.rgb/luminance,vec3f(.69),vec3f(1.29));
 environment*=mix(vec3f(.98),tint,select(.18,.65,curtain));
 let inside=mix(vec3f(.122,.15,.16),vec3f(.47,.49,.46),room)+vec3f(.12,.10,.075)*smoothstep(.69,.73,noise)*resolved;
 let reflectivity=mix(select(.38+.19*seed,.66+.17*seed,curtain),1.,grazing);
 let glint=pow(solar,205.)*(.23+.30*seed)*max(0.,dot(n,frame.sunLog.xyz));
 return mix(inside,environment,reflectivity)+glint*vec3f(1.,.92,.76);
}

@fragment fn city(v: Vertex) -> Pixel {
 let image=textureSample(ortho,filtering,model.crop.xy+v.uv*model.crop.z).rgb;
 // WebGPU fragment Y increases downwards.
 let normal=normalize(cross(dpdy(v.eye),dpdx(v.eye)));
 let sun=max(0.,dot(normal,frame.sunLog.xyz));
 let style=v.paint.a*(255./32.);
 let seed=fract(style);
 let kind=i32(floor(style+.001));
 let industrial=kind==1;
 let tower=kind==3||kind==5;
 let meters=v.wall-vec2f(0.,8.);
 let period=vec2f(select(select(2.55+seed,1.7+.63*seed,tower),5.+1.8*seed,industrial),3.2);
 let cell=meters/period;
 var grid=abs(fract(cell)-.5);
 let span=max(fwidth(cell),vec2f(.005));
 if(any(v.uv<vec2f(0))||any(v.uv>vec2f(1))){discard;}
 if(v.wall.y<0.){
  let roof=mix(image,v.paint.rgb,.09)*(.8+.29*sun);
  return finish(v,select(roof,v.paint.rgb*(.62+.55*sun),v.wall.y< -1.5),0.);
 }
 let resolved=1.-smoothstep(.25,1.1,max(span.x,span.y));
 let noise=fract(sin(dot(floor(cell),vec2f(25.29,38.35))+17.2*seed)*8513.7);
 var plaster=v.paint.rgb*(.9+.17*seed);
 var paneColor=vec3f(0);
 var size=select(vec2f(.212,.264),vec2f(.414,select(.35,.464,kind==5)),tower);
 if(industrial){
  let rib=cos(meters.x*19.)*(1.-smoothstep(.08,.32,span.x*period.x));
  plaster*=.97+.035*rib-.17*(1.-smoothstep(.004,.018+span.x,grid.x));
  size=vec2f(.278,.285);
  grid.y=abs(cell.y-.315);
  paneColor=plaster*(.56+.22*seed+.055*cos(meters.y*15.));
 }
 let pane=1.-smoothstep(size-.5*span,size+.5*span,grid);
 let rim=1.-smoothstep(size+.014-.5*span,size+.045+.5*span,grid);
 var glass=mix(4.*size.x*size.y,pane.x*pane.y,resolved);
 var reveal=max(0.,rim.x*rim.y-pane.x*pane.y)*resolved;
 if(industrial){
  let dock=step(.38,noise)*(1.-smoothstep(.65,.76,cell.y));
  glass*=dock;
  reveal*=dock*1.6;
 }else{
  let sill=1.-smoothstep(.005,.04+span.y,abs(fract(cell.y)-.212));
  plaster+=vec3f(.11,.102,.085)*sill*pane.x*resolved;
  let band=fract(sin(dot(floor(cell*vec2f(.19,1.)),vec2f(7.2,29.3))+seed)*493.7);
  let room=mix(.29,.59*band+.41*noise,resolved);
  paneColor=glazing(v,normal,seed,room,noise,resolved,kind==5);
  if(kind==5){plaster=mix(plaster,paneColor,.61);}
 }
 var rgb=mix(plaster*(.69+.51*sun),paneColor*select(1.,.68+.51*sun,industrial),glass);
 rgb*=1.-.43*reveal;
 rgb*=.63+.37*smoothstep(-.5,select(6.,1.45,industrial),meters.y);
 let light=glass*step(select(.78,.96,industrial),noise)*(1.-smoothstep(1200.,5700.,-v.eye.z));
 return finish(v,rgb,light);
}
`

export const filterShader=`
@group(0) @binding(0) var filtering: sampler;
@group(0) @binding(1) var image: texture_2d<f32>;
struct Screen {
 @builtin(position) position: vec4f,
 @location(0) uv: vec2f,
}
@vertex fn screen(@builtin(vertex_index) id: u32) -> Screen {
 let uv=vec2f(f32((id<<1u)&2u),f32(id&2u));
 return Screen(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);
}
@fragment fn downsample(p: Screen) -> @location(0) vec4f {
 return textureSample(image,filtering,p.uv);
}
`
