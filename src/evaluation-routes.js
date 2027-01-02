import {experimental} from './flight-display.js'
// Shared by the same-origin test directory, the GitHub guide and the link tests.
// No test runs until a reader explicitly opens a link.
const replay = (call,t,query='') => '/?replay='+call+'&t='+t+(query?'&'+query:'')
const lab = query => '/fleet.html?'+query
const photo = 'pause=1&sun=day'
const render = (call,t,a,e) => replay(call,t,'elevation='+e+'&bearing='+a+'&sun=day&weather=off&pause=1&tiles=1')
const places = [
  ['Manhattan','RPA5753',132,-52,'Look across the Hudson toward the city.'],
  ['Newark','UAL441',348,0,'Check the runway and terminal at low altitude.'],
  ['San Francisco','UAL1558',73,-52,'Compare the coastline with distant ground.'],
  ['JFK','DAL2702',170,0,'Inspect the airport edge and the water.'],
  ['Blue Ridge','DAL988',180,-52,'Check fine detail on the nearer ridges.'],
  ['Philadelphia','BAW6RB',373,-52,'Follow the river and inspect the near bank.'],
  ['Sacramento','UAL1558',605,-52,'Check the wider view at cruise altitude.'],
  ['Atlanta','DAL1226',0,-52,'Start at the first saved position.'],
]
const tile = (kind,radius) => ([place,call,t,a]) =>
  [radius+'×',replay(call,t,photo+'&bearing='+a+'&elevation=8&tiles='+kind+(radius===2?'&globeRadius=2':''))]
const globe = (kind,count) => places.slice(0,count).map(p=>[p[0]+' · '+p[1],p[4],tile(kind,1)(p),tile(kind,2)(p)])
export const groups=[
  {id:'render',title:'Rendering performance',
   note:'Start with Newark. Use the same display resolution on each run. Wait for detail to settle, turn 180°, then return. These links pause the replay in daylight with weather off.',
   rows:[
    ['Newark · UAL441','Time the first sharp runway and the settled view separately.',['348 s',render('UAL441',348,0,8)],['356 s',render('UAL441',356,0,8)]],
    ['Manhattan · RPA5753','Compare the skyline and the nearest buildings after a turn.',['132 s',render('RPA5753',132,-52,8)]],
    ['Colorado · DAL1420','Look for seams when zooming toward a wing.',['86 s',render('DAL1420',86,-48,19)]],
   ]},
  {id:'globe',title:'Globe only',
   note:'Wait for Ready and 0 flight tiles. Choose Show flight view, turn while paused, then choose Load full detail. Compare exact coverage with coarser ground. The default radius is 1×.',
   rows:globe('globe',5)},
  {id:'turn',title:'Turn and return',
   note:'In Tile activity, wait for the ground to settle, choose Turn 180°, wait, then Return. Compare retained and reloaded tiles. Press O to hide the globe and 360° to reopen it.',
   rows:globe('1',8)},
  {id:'replay',title:'Recorded flights',
   note:'All eight tracks run from saved positions. Ground scenery still streams. Pause before copying the camera link to share the same instant.',
   rows:[
    ['Delta 988 · A320','Blue Ridge Mountains. Move between the inlet and the cockpit.',['Day',replay('DAL988',180,'sun=day')],['Engine',replay('DAL988',180,photo+'&bearing=-23&elevation=-5&zoom=0.41&focus=-5.736,-2.567,-7.502&power=4.8')],['Glass',replay('DAL988',180,photo+'&bearing=-51&elevation=8&zoom=0.60&focus=-1.05,-0.5,-16.46&power=6.2')]],
    ['Delta 2702 · A321neo','JFK approach. Inspect lighting and the coastline.',['Day',replay('DAL2702',170,'sun=day')],['Night',replay('DAL2702',247,'sun=night')]],
    ['United 1558 · 777-300ER','Climb out of San Francisco into a cloud deck.',['Climb',replay('UAL1558',63)],['Clear',replay('UAL1558',63,'weather=off')]],
    ['British Airways 6RB · A350-1000','Philadelphia. Watch the Delaware River as the plane descends.',['Approach',replay('BAW6RB',348)],['River',replay('BAW6RB',373,'sun=day')]],
    ['Delta 1226 · 717-200','Atlanta. Check the runway, landing gear and ground clearance.',['Final',replay('DAL1226',453)]],
    ['Delta 1420 · A321neo','Colorado Rockies. Compare labels and distant terrain.',['Names',replay('DAL1420',86,'names=1')],['Wing',replay('DAL1420',86,photo+'&bearing=81&elevation=24&zoom=.42')]],
    ['Republic 5753 · E170','Manhattan. Press Play in the lower view to watch the gear extend.',['City',replay('RPA5753',132,photo)],['README view',replay('RPA5753',179,photo+'&bearing=-42&elevation=14&zoom=0.735&focus=0,-1.6,1.3&power=1')],['Gear',replay('RPA5753',350,'sun=day&pause=1&bearing=-52&elevation=-9&zoom=.89&weather=off')]],
    ['United 441 · 767-300','Newark. The recording ends at the last airborne report.',['Approach',replay('UAL441',348,'bearing=0&elevation=8&sun=day')],['Last report',replay('UAL441',394.7,'pause=1&bearing=0&elevation=9')]],
   ]},
  {id:'display',title:'Compare flight engines',
   note:'Same paused Manhattan flight at 2:12 with daylight, clear skies and the 1× globe. Start with 1080p. Open each link separately for a fresh load, or use Layers to change the current view.',
   rows:[
    ['Cesium ion (Full)','Google 3D with CesiumJS. The default on tablets and computers.','engine=cesium&terrain=photo'],
    ['Open Scenery (Optimized)','Survey imagery and reconstructed buildings. No ion token required.','engine=open&terrain=terrain'],
    ...(experimental?[['WebGPU (Experimental)','Open data with the Rust terrain renderer.','engine=webgpu&terrain=terrain']]:[])
   ].map(([label,description,mode])=>[label,description,...['1080p','4k'].map(resolution=>[
    resolution==='4k'?'4K':'1080p',replay('RPA5753',132,photo+'&weather=off&bearing=-52&elevation=8&'+mode+'&resolution='+resolution)
   ])])},
  {id:'layers',title:'Scenery and cameras',
   note:'Change one variable at a time. Use the layer menu to compare the same view. Tile activity works in Google 3D and Open Scenery.',
   rows:[
    ['Manhattan ground','Compare photogrammetry with terrain, imagery and buildings in Cesium.',['Google 3D',replay('RPA5753',132,photo+'&bearing=-52&elevation=8&engine=cesium&terrain=photo')],['Terrain',replay('RPA5753',132,photo+'&bearing=-52&elevation=8&engine=cesium&terrain=terrain')]],
    ['JFK water','Compare water reflections with the captured imagery.',['On',replay('DAL2702',170,photo)],['Off',replay('DAL2702',170,photo+'&water=off')]],
    ['Blue Ridge light','Compare the same exterior in three lighting conditions.',['Day',replay('DAL988',180,photo)],['Golden',replay('DAL988',180,'pause=1&sun=golden')],['Night',replay('DAL988',180,'pause=1&sun=night')]],
    ['Newark camera','Check the saved framing from each direction.',['Front',replay('UAL441',348,photo+'&view=front')],['Side',replay('UAL441',348,photo+'&view=side')],['Tail',replay('UAL441',348,photo+'&view=tail')],['Above',replay('UAL441',348,photo+'&view=above')]],
    ['Delta A320 paint','Compare the airline finish with the neutral exterior.',['Paint',replay('DAL988',180,photo+'&view=side')],['Base',replay('DAL988',180,photo+'&view=side&paint=off')]],
   ]},
  {id:'lab',title:'Aircraft Lab',
   note:'These checks need the relevant installed aircraft. They run without Cesium. Use G for gear, D for lighting and the controls for partial motion where supported.',
   rows:[
    ['Delta A220-100','Check the engine fan, landing gear doors, flaps and lights.',['Day',lab('model=a221-delta')],['Night',lab('model=a221-delta&dark=1&gear=1&flaps=1&spin=.62')]],
    ['Delta A320','Compare airline and base paint on N357NW.',['Paint',lab('model=a320%2FDAL&reg=N357NW')],['Base',lab('model=a320%2FDAL&reg=N357NW&base=1')]],
    ['United 767-400ER','Inspect both sides of N76065, the adapted paint and the tail.',['Exterior',lab('model=b764%2FUAL&reg=N76065&a=-46&e=14&z=1.08')]],
    ['JetBlue A320','Inspect the overwing exits and blue nacelles on N708JB.',['Exterior',lab('model=a320-jbu-rb&reg=N708JB&a=64&e=9&z=1.12')]],
    ['CRJ900','Watch the light size and attachment points while orbiting.',['Lights',lab('model=crj900-dal-rb&dark=1&gear=1')]],
    ['Embraer 170','Reverse the mechanism and inspect the underside.',['Gear',lab('model=e170&gear=1&a=-46&e=-11&z=1.08')]],
    ['3DAir house finish','Check the illustrated fallback paint and registration.',['E175',lab('model=hd-e75l-3dair&reg=N761YX')]],
    ['Missing aircraft','B350 uses a labeled BE20 substitute. This can record a local gap.',['Substitute',lab('type=B350')],['Requests','/requests.html']],
   ]},
  {id:'live',title:'Live lookup',
   note:'Live examples depend on current coverage. A flight may have landed, changed its callsign or left the feed. Try a visible aircraft on the map for a current link.',
   rows:[
    ['Regional map','Search by callsign, registration or transponder address.',['Map','/'],['Lab','/fleet.html']],
    ['United 441','Use the current flight to compare nearby traffic and globe behavior.',['Live','/?flight=UAL441&sun=day'],['Solo','/?flight=UAL441&sun=day&traffic=off'],['Globe','/?flight=UAL441&sun=day&tiles=globe']],
   ]},
]
