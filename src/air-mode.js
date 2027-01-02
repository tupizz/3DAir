// The satellite map and phone replays have no dependency on the flight
// renderer. Only load its WebGL, sound and 3D model code on supported devices.
export {availableModel} from './aircraft-files.js'
export {EngineAudio} from './engine-audio.js'
export {TilePanel} from './tile-panel.js'

// Lazy imports keep both 3D engines out of the map and load only the
// selected backend. A renderer switch reuses the already loaded modules.
export async function renderer(engine){
 if(typeof __WEBGPU_SCENERY__!=='undefined'&&__WEBGPU_SCENERY__&&engine==='webgpu'){
  return (await import('./webgpu/world.js')).FlightWorld
 }
 const module=await (engine==='open'?import('./open/world.js'):import('./world.js'))
 return module.FlightWorld
}
