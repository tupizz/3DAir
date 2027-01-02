# A WebGPU turn over Manhattan

This branch tests the [camera turn in issue 25](https://github.com/Tokens4Humanity/3DAir/issues/25).
The first view draws terrain, imagery and buildings.
It leaves out the aircraft, sky, water effects, detailed roofs, trees, freight, bridges, shadows and overhead globe.
The aircraft and paint still load to keep the same replay and camera.
Do not use this branch for live flight.
It does not yet recover from a lost WebGPU device.

The normal build keeps Cesium ion at 1080p and Open Scenery as the other choice.
Phones stay on the map.
Neither `npm ci` nor `npm run build` needs Rust.
The extra picker entry and module are available only in the experimental build.

## Repeat the turn on another GPU

Use a clean checkout of this branch.
Run `npm ci` and install Chromium with `npx playwright install chromium`, or set `BROWSER` to an installed Chromium browser with hardware acceleration.
Install rustup and add the exact compiler and standard library with `rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown`.
The build uses `rustup run` so it does not need a new default toolchain.
The open comparison uses a free local port.
Only the optional Cesium comparison needs port 5183.

```sh
node tools/compare-scenery.mjs --fixed --pairs=2
```

The command builds the Wasm module and the temporary viewer, then opens one fresh browser at a time.
It plays the paused RPA5753 recording at 2:12 in daylight with weather off, bearing -52° and elevation 8°.
The main buffer is 1920 × 1080.
The globe stays closed for all three views.
The first round visits them in the order below.
The second reverses that order.

| Visit | Renderer | What draws |
| --- | --- | --- |
| open | Open Scenery on WebGL 2 | The full flight scene |
| webgpu | Rust and WebGPU | Terrain and buildings |
| ground | Open Scenery on WebGL 2 | Terrain and buildings |

Comparing only the first two favors WebGPU.
The last visit uses the same camera, worker and tile selection as the first.
The temporary build omits the passes missing from WebGPU.
Materials and lighting can still differ.
All three visits use the [building reader in PR 26](https://github.com/Tokens4Humanity/3DAir/pull/26).
The comparison code changes those settings only in its own build.

With `--fixed`, the command first visits the requested cameras in Open Scenery and WebGPU.
These visits only prepare the data.
The local server keeps the open imagery, elevations, building ranges and canopy cells in memory until the command exits.
It then stops adding responses and waits 12 ms before returning each one.
If a later visit needs a missing response, the command records an invalid visit and stops.
The file `sources.json` gives counts, total bytes and the delay.
Only the preparation step can reach the open providers.
Leave out `--fixed` to measure live delivery instead.

Set `--pairs=8` to collect eight rounds, four in each order.
Each pair of controls shares the WebGPU visit in its round.
Use `--play` to include four seconds paused and eight seconds of playback.
Use `--city=newark` or `--city=colorado` for a different recording and `--resolution=4k` for 3840 × 2160.
The `--matrix` option replaces both settings and runs all three recordings at both resolutions.
Only `--cesium` adds a separate live Cesium ion visit.
It consumes provider traffic and needs access from the preview origin.
It cannot be combined with `--fixed`.
The WebGPU and Open Scenery visits never request Google 3D.

## Read a result

The command prints the local output directory under `.local/qa`.
Keep the plan, the browser version, the JSON record of each visit and `paired.json` together.
The paired report subtracts each control from WebGPU within a round.
It excludes trios with different camera positions or selected cells.
For at least two complete rounds it gives the mean difference and a two-sided Student t interval at 95%.
Both comparisons use the same WebGPU visit.
A single round has no interval.
A missing response size leaves the repeat-byte difference unavailable.
Do not send credentials, URLs with signatures, imagery or response bodies.
Report incomplete visits and software adapters separately.

- `terrain95` counts milliseconds from the command until 95% of the final terrain tiles first appear.
  `detail95` includes the other selected tiles.
  Neither measures the sharpness of individual pixels.
- `settled` starts at the command and ends at the beginning of at least 550 ms with the camera aligned and the surfaces ready.
- `frameMedian`, `frame95` and `worst` measure the time between animation callbacks in milliseconds.
  They do not measure when the screen displayed each frame.
- `activity.reused` counts the original tiles still resident on return.
  `activity.again` counts new copies of original tiles.
  `newTiles` counts tiles outside the original set.
  `net.repeatBytes` counts finished transfers for the same open resource and byte range within a visit.
- `peakScene` is the surface's estimate in bytes.
  `peakHeap` depends on browser support.
  The WebGPU counters cover native buffers and textures separately.
  These overlap and should not be added.
- Live requests, other applications and the device driver can affect all three visits.
  The public command has no host or calibration filter.
  Even with fixed responses, use it as a diagnostic.
  The controlled study also checks the host and probes the browser before and after each flight.

## How the experiment builds

Rust selects tiles, schedules transfers and issues indexed draws through a WebGPU bridge.
JavaScript keeps the replay, open data worker, coverage while tiles load and browser resource handles.
Each Wasm instance keeps a quadtree of the fixed cell bounds.
The bridge sends new height ranges before traversal and reads the visible nodes in one postorder batch per selection.
Each pass still checks its camera, projection, pixel threshold and zoom policy.
Open Scenery resolves the result against the currently available imagery.
When a cell ages out, its slot can be reused only after its children and resident layers have gone.
The module has no package dependencies.
The [GPL client source](../tools/webgpu/scenery.rs) started at [abc05f7](https://github.com/tupizz/3DAir/blob/abc05f798ea144575eaa2eca11d3f9de54a778f0/tools/webgpu/scenery.rs).
The experimental branch keeps the matching source and bridge together so changes to their shared data layout travel in one commit.
The [public export](../tools/community/public-files.mjs) admits only that Rust path and excludes Wasm binaries.
The [build tool](../tools/build-scenery.mjs) reads the local source and writes the binary under `.local`.

After editing the module, run the selector and transfer tests against a fresh build.

```sh
node tools/build-scenery.mjs
node --test tests/webgpu*.test.mjs
```
