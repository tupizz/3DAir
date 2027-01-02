// Pass rendering choices in links so two people can compare the same view.
// Opening somebody else's link must not overwrite this device's preferences.
export const engines=[['cesium','Cesium ion (Full)'],['open','Open Scenery (Optimized)']]
export const experimental=typeof __WEBGPU_SCENERY__!=='undefined'&&__WEBGPU_SCENERY__
if(experimental)engines.push(['webgpu','WebGPU (Experimental)'])
export const resolutions=[['1080p','1080p'],['4k','4K']]
const valid=(value,options)=>options.some(([key])=>key===value)
// Older comparison links can request a photographic layer on Open Scenery.
// Only the Cesium renderer supports it, regardless of saved preferences.
export const sceneryMode=(engine,terrain)=>engine==='open'||engine==='webgpu'||terrain==='terrain'?'terrain':'photo'
export function readDisplay(params,storage){
 const get=key=>{try{return (storage??localStorage).getItem('3dair.'+key)}catch{return null}}
 const preferred=(name,choices)=>[params.get(name),get(name)].find(value=>valid(value,choices))??choices[0][0]
 // Older terrain links predate the second engine.
 const terrain=params.get('terrain')
 const requested=params.get('engine')??get('engine')
 const engine=requested==='webgpu'&&!experimental?'open':!params.has('engine')&&terrain==='terrain'?'cesium':preferred('engine',engines)
 const resolution=preferred('resolution',resolutions)
 return {engine,resolution,mode:sceneryMode(engine,terrain)}
}
export function saveDisplay(key,value,storage){
 try{(storage??localStorage).setItem('3dair.'+key,value)}catch{}
}
export function displayScale(width,height,resolution){
 // Fit the whole viewport in a landscape or portrait drawing buffer. A 16:9
 // window gets the exact target at any devicePixelRatio. Never crop or stretch.
 if(!(width>0&&height>0))return 1
 const multiple=resolution==='4k'?2:1
 return multiple*Math.min(1920/Math.max(width,height),1080/Math.min(width,height))
}
