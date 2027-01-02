// Only the temporary comparison build installs this Vite plugin. Keep
// PR 26's range policy identical on both engines. In the second Open
// Scenery control omit the passes the WebGPU prototype does not draw.
// Keep the surface selection, worker and aircraft preparation intact.
const groundShader=[
 'precision highp float;',
 'precision highp sampler2D;',
 'uniform sampler2D colorTexture;',
 'uniform sampler2D depthTexture;',
 'in vec2 v_textureCoordinates;',
 'out vec4 out_FragColor;',
 'void main(){',
 ' vec2 st=v_textureCoordinates;',
 ' float d=texture(depthTexture,st).r;',
 ' vec3 c=texture(colorTexture,st).rgb;',
 ' out_FragColor=vec4(d>=.999999||d<=.000001?vec3(.6,.76,.91):c,1.);',
 '}'
].join('\n')

export function controls(){
 return {name:'scenery-controls',enforce:'pre',transform(text,id){
  const once=(before,after)=>{
   if(text.split(before).length!==2)throw Error('Check the flight comparison against '+id.split('/').at(-1))
   text=text.replace(before,after)
  }
  const only='globalThis.measureFlight?.groundOnly'
  if(id.endsWith('/src/main.js')){
   once('if(import.meta.env.DEV)window.airQA','window.airQA')
  }else if(id.endsWith('/src/earth/buildings.js')){
   const fetch="read(url,{cache:'no-store',headers:{range}"
   if(!text.includes(fetch))once('read(url,{headers:{range}',fetch)
  }else if(id.endsWith('/src/earth/open.js')){
   const cells="makeStore('buildings',6)"
   if(!text.includes(cells))once("makeStore('buildings',3)",cells)
   once('  if(this.planRoofs){','  if('+only+')this.planRoofs=this.lightPlan=null\n  if(this.planRoofs){')
   once('    const tree=this.trees.get(tile)','    if('+only+')continue\n    const tree=this.trees.get(tile)')
   once('if(item.cargo)scene.add(item.cargo.mesh)','if(item.cargo&&!'+only+')scene.add(item.cargo.mesh)')
   once('const bridges=this.bridges.add','const bridges='+only+'?0:this.bridges.add')
  }else if(id.endsWith('/src/open/atmosphere.js')){
   once('this.shader=this.volume.shader','this.shader='+only+'?'+JSON.stringify(groundShader)+':this.volume.shader')
  }else if(id.endsWith('/src/earth/composite.js')){
   once('    aircraft()','    if(!'+only+')aircraft()')
  }else return
  return text
 }}
}
