import {Vector3} from 'three'
import {ecef,unproject,rad,radius} from './geodesy.js'
import {terrarium} from './map-grid.js'
export {terrarium}

// Terrarium contains numeric samples. Decode before filtering, including
// the carry between the low and high bytes. Pixel centres lie inside a tile.
const sample=(data,i)=>terrarium(data[i],data[i+1],data[i+2])
export function elevation({data,width},u,v){
 const x=Math.min(width-1,Math.max(0,u*width-.5)),y=Math.min(width-1,Math.max(0,v*width-.5))
 const i=Math.floor(x),j=Math.floor(y),s=x-i,t=y-j
 const a=4*(j*width+i),b=i+1<width?a+4:a
 const step=j+1<width?4*width:0
 return (1-t)*((1-s)*sample(data,a)+s*sample(data,b))+
  t*((1-s)*sample(data,a+step)+s*sample(data,b+step))
}

export function sampleTile(source,tile){
 const scale=2**(source.z-tile.z)
 const x=tile.x*scale-source.x,y=tile.y*scale-source.y
 return (u,v)=>elevation(source,x+u*scale,y+v*scale)
}

// Clockwise around the boundary, starting at the northwest corner.
function rim(i,n){
 const stride=n+1
 return i<n?i:i<2*n?n+(i-n)*stride:i<3*n?stride*stride-1-(i-2*n):(4*n-i)*stride
}

// Full tiles of a given resolution use the same diagonals and coordinates.
// Partial tiles need a private layout because patchGrid remaps their UVs.
export function gridLayout(n){
 const inner=(n+1)**2,uv=new Float32Array((inner+4*n)*2)
 const indices=new Uint16Array((n*n+4*n)*6)
 let k=0
 const quad=(a,b,c,d)=>{
  indices[k++]=a;indices[k++]=b;indices[k++]=c
  indices[k++]=c;indices[k++]=b;indices[k++]=d
 }
 for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
  const a=j*(n+1)+i,b=a+n+1
  uv[2*a]=i/n;uv[2*a+1]=j/n
  if(i<n&&j<n)quad(a,b,a+1,b+1)
 }
 for(let i=0;i<4*n;i++){
  const a=rim(i,n),next=(i+1)%(4*n)
  uv[2*(inner+i)]=uv[2*a]
  uv[2*(inner+i)+1]=uv[2*a+1]
  quad(a,rim(next,n),inner+i,inner+next)
 }
 return {uv,indices}
}

// A small vertical wall joins levels with different edge sampling. Apply
// the same imagery coordinates on both sides to avoid a dark fringe.
export function meshGrid({x,y,z},n,height,geoid,{shared=false}={}){
 const middle=unproject({x:x+.5,y:y+.5,z})
 const center=ecef(middle.lat,middle.lon)
 const width=2*Math.PI*radius*Math.cos(middle.lat*rad)*2**-z
 const skirt=Math.min(750,Math.max(20,.04*width))
 const inner=(n+1)**2,count=inner+4*n
 const positions=new Float32Array(count*3)
 const heights=new Float32Array(inner)
 const p=new Vector3()
 let low=Infinity,high=-Infinity
 const add=(i,u,v,drop)=>{
  const {lat,lon}=unproject({x:x+u,y:y+v,z})
  const h=height(u,v)+geoid(lat,lon)
  if(!drop){heights[i]=h;low=Math.min(low,h);high=Math.max(high,h)}
  ecef(lat,lon,h-drop,p).sub(center).toArray(positions,3*i)
 }
 for(let j=0;j<=n;j++)for(let i=0;i<=n;i++)add(j*(n+1)+i,i/n,j/n,0)
 // Signed east and north components of the upward unit normal.
 // A central difference smooths the two triangle orientations. At the
 // boundary use one cell and carry the same normal down the skirt.
 const slope=new Int8Array(count*2),step=n/width
 for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
  const k=j*(n+1)+i
  const west=i?k-1:k,east=i<n?k+1:k
  const north=j?k-n-1:k,south=j<n?k+n+1:k
  const x=(heights[west]-heights[east])*step/(east-west)
  const y=(heights[south]-heights[north])*step*(n+1)/(south-north)
  const scale=127/Math.sqrt(1+x*x+y*y)
  slope[2*k]=Math.round(x*scale)
  slope[2*k+1]=Math.round(y*scale)
 }
 for(let i=0;i<4*n;i++){
  const a=rim(i,n)
  // Match the original skirt samples read from the Float32 UV buffer.
  add(inner+i,Math.fround((a%(n+1))/n),Math.fround(Math.floor(a/(n+1))/n),skirt)
  slope[2*(inner+i)]=slope[2*a]
  slope[2*(inner+i)+1]=slope[2*a+1]
 }
 const layout=shared?{segments:n}:gridLayout(n)
 return {positions,...layout,center,low,high,heights,slope}
}

// Pick the same diagonal as the index buffer. Bilinear filtering at a
// non-planar quad would float a wheel above the visible triangle.
export function renderedHeight({heights},u,v){
 if(!heights||u<0||v<0||u>1||v>1)return
 const stride=Math.sqrt(heights.length),n=stride-1
 const x=Math.min(n-1,Math.floor(u*n)),y=Math.min(n-1,Math.floor(v*n))
 const a=x+y*stride,b=a+stride,s=u*n-x,t=v*n-y
 return s+t<=1?heights[a]*(1-s-t)+heights[a+1]*s+heights[b]*t:
  heights[b+1]*(s+t-1)+heights[b]*(1-s)+heights[a+1]*(1-t)
}

// Only needed along a partially loaded boundary. The source grid already
// contains the geoid offset. Remap UVs, including the skirt, into its image.
export function patchGrid(base,region,terrain){
 const scale=2**(region.z-base.z)
 const x=region.x-base.x*scale,y=region.y-base.y*scale
 const n=Math.max(4,Math.round((Math.sqrt(terrain.heights.length)-1)/scale))
 const grid=meshGrid(region,n,(u,v)=>renderedHeight(terrain,(x+u)/scale,(y+v)/scale),()=>0)
 for(let i=0;i<grid.uv.length;i+=2){
  grid.uv[i]=(x+grid.uv[i])/scale
  grid.uv[i+1]=(y+grid.uv[i+1])/scale
 }
 return grid
}
