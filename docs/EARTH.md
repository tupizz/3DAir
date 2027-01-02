# How 3DAir builds open scenery

Choose **Open Scenery (Optimized)** on the map or in **Layers** to use the renderer adapted from [Tadeu Tupinambá’s proposal](https://github.com/Tokens4Humanity/3DAir/pull/18). It runs without a Cesium ion token. For Google Photorealistic 3D Tiles, switch engines to **Cesium ion (Full)**. The homepage map remains Geowatch.

Open [Newark at 348 seconds](http://127.0.0.1:5183/?engine=open&replay=UAL441&t=348&elevation=8&bearing=0&pause=1&sun=day&weather=off&tiles=1).
The photograph shows the roofs and freight yard behind the engines.
Turn the camera.
The warehouses keep their footprint, the doors move out of sight and the walls catch the light.
The map, these objects and the north-up globe all work without a key.

A place can have a good height survey, old photography and incomplete building records.
Open scenery combines them without claiming that they were measured together.
The aircraft position and time come from a different source.
Never use the reconstruction to infer current traffic, obstacles or a safe flight path.

## From a survey to an object

[Xue et al., SceneAnything](https://arxiv.org/pdf/2611.25340) build mesh scenes from video.
Their [100 examples](https://research.nvidia.com/labs/rtr/project/sceneanything/all_results/) illustrate why a model should survive a change of viewpoint.
We use two ideas from this work.
Fit reusable parts where the evidence supports them.
Spend the most effort on features a viewer can resolve.
Our inputs are georeferenced surveys and mapped features.
We do not run the paper's video reconstruction pipeline, include its examples or need an inference service.

| Feature | Source evidence | What 3DAir adds |
| --- | --- | --- |
| [Hills](../src/earth/topography.js) | Mapterhorn elevations and survey imagery | A local grid, interpolated heights and narrow skirts that cover adjacent edges. EGM96 estimates the difference between sea level and ellipsoid height. |
| [Buildings](../src/earth/buildings.js) | Overture footprints, holes, parts, heights, levels and occasional material tags | A base at local ground level, a wall perimeter and a triangulated roof. An absent height uses 3.2 m per floor or two floors if no count is given. |
| [Roofs and facades](../src/earth/architecture.js) | Plan, building class, roof shape, slope direction and colour when available | Fitted ridges for simple plans. A courtyard or ambiguous slope keeps a simple roof. Glazing, plaster, ribs, sills, doors and lights follow deterministic patterns. |
| [Glass](../src/earth/skyline.js) | Nearby building geometry | A view-dependent sky reflection with approximate occlusion by nearby roofs. Reflections cannot show interiors, aircraft or the back of a building. |
| [Bridges](../src/earth/bridges.js) | Six mapped towers and published dimensions for three East River crossings | A deck, approaches, cables, supports and lights. Other crossings may still appear flat. |
| [Trees](../src/earth/canopy.js) | Estimated height above ground and a coastal land mask | Crown centres at supported peaks. A cluster may represent several trees. Trunks, branching, leaf shape, width and colour are estimates. |
| [Freight](../src/earth/cargo.js) | Aligned rectangles in the New Jersey 2020 survey around Newark | Instanced boxes with estimated heights and corrugated sides. A trailer can look like a container. This step requires native pixels and browser support for video frame conversion. |

Each tree uses a fixed set of [cutout branches](https://tecnicas-visuais-jogos.vercel.app/t/recorte.md) around one trunk.
All trees share a 192 pixel square texture generated from a fixed seed.
The branches stay in place as the camera moves.
Light follows the shape of the crown, which softens the edges where the branches cross.
A cell switches to 15 branch clusters when a 12 m crown at its centre would span more than 14 pixels.
It returns to eight below 10 pixels.
The flight and overhead cameras make that choice independently.
A solid proxy casts the shadow at both levels.

The [ground material](../src/earth/material.js) uses two signed bytes per vertex for the slope normal.
The shader changes the light relative to a level patch facing the same sky.
The response tapers on steep terrain to avoid darkening an existing photographic shadow too far.
Changing the sun cannot remove shadows or snow baked into a survey.

The [source register](SOURCES.md#open-scenery-sources) lists licenses, modifications, data dates and credits.
All reconstruction runs on the open layer.
The optional photographic layer has a separate renderer.
No part of this process samples a Google model or photograph.

## How much work fits in a frame

The [game graphics guide](https://tecnicas-visuais-jogos.vercel.app/llms.txt) gives worked examples of [instancing](https://tecnicas-visuais-jogos.vercel.app/t/instancia.md), [levels of detail](https://tecnicas-visuais-jogos.vercel.app/t/lod.md), [visibility](https://tecnicas-visuais-jogos.vercel.app/t/culling.md) and [glass](https://tecnicas-visuais-jogos.vercel.app/t/vidro.md).
The following limits reflect this viewer's cameras and data.

1. Select the camera frusta in Earth coordinates.
   Clip the overhead selection to the circle and resolve missing image regions against loaded ancestors.
   [Coverage](../src/earth/coverage.js) can tighten the height bounds as the survey arrives.
2. Request the nearest visible building cells below 5,200 m above ground.
   Each view considers at most 32 cells within a range of 4.2 to 8 km.
   Below 2,500 m, the canopy adds at most ten cells for the main camera and five for the inset, with a cap of 16,000 crowns per cell.
   The two views share resident data.
3. In [one worker](../src/earth/earth-worker.js), decode current raster and vector requests and build the buffers.
   Keep vertices in metres near each tile centre.
   A single terrain sample can serve several image tiles, building foundations, trees and the clearance strip.
   Full ground tiles send their grid size with the positions, heights and slopes.
   The [surface](../src/earth/open.js) counts one copy of the [UV and index buffers](../src/earth/material.js) per grid size on the CPU and one on the GPU.
   Both cameras use those buffers.
   The last tile drawn at that size releases the GPU buffers when it leaves the cache.
   A tile still waiting for its first draw can upload them again.
   [Partial tiles](../src/earth/patches.js) keep their own coordinates because they use a crop of a larger image.
4. Batch building parts by cell.
   Reuse visible survey tiles in a [roof mosaic](../src/earth/roof.js) up to 2,048 pixels wide.
   Filter repeating wall detail by its screen footprint.
   The three suspension bridges start drawing at a projected span of 28 pixels, with finer parts at 82 and 220 pixels.
5. Reuse a local [sun depth map](../src/earth/city-shadows.js) up to 2,048 pixels wide.
   A separate 1,024 pixel top-down map can darken glass facing a nearby wall on a low daytime pass.
   It fades out by 920 m above ground.
   Camera movement alone need not rebuild these maps.
6. Draw the sky, selected aircraft and overhead view through the [shared WebGL renderer](ARCHITECTURE.md#choosing-the-ground-renderer).
   A paused, settled scene can stop drawing.
   See [the measurement protocol](PERFORMANCE.md) for a fair comparison.

## How to check a change

Start the [local viewer](../README.md#run-locally) and open the [engine comparisons](http://127.0.0.1:5183/evaluation.html#display). Match weather, camera, time, resolution and the overhead radius. Compare the sides of a tower from different directions, the road between bridge towers, tree cover, roofs and water edges. Turn 180° and return. Use Tile activity to separate new requests from tiles held in memory.

Use the [Newark approach](http://127.0.0.1:5183/?engine=open&replay=UAL441&t=348&pause=1&sun=day&weather=off) and [Colorado flight](http://127.0.0.1:5183/?engine=open&replay=DAL1420&t=86&pause=1&sun=day&weather=off) to check low and high altitude. Different surveys, estimated heights or an inaccurate geoid correction can leave seams. High magnification enlarges existing pixels beyond the survey's native detail.
