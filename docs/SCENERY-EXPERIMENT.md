# Where does Open Scenery spend the time?

The [Manhattan comparison](VERIFICATION.md#flight-engine-comparison) showed a 4.83 s camera descent and a 13.53 s wait for both views.
That leaves 8.70 s after the descent on the reference Mac.
It does not say how many of those seconds went into computation.
[Issue 25](https://github.com/Tokens4Humanity/3DAir/issues/25) asks whether a separate renderer could help.

## Decision before the Rust trial

Start with the largest measured worker computation.
First test a small JavaScript change if the trace suggests one.
Compare Rust against the fastest correct JavaScript version, using three interleaved pairs of fresh browser processes at Manhattan, 1080p, globe visible.

Keep a Wasm path only if all of these hold.

- Median time from navigation to both views settling falls by at least 10% and at least 750 ms.
  Count downloading, validating, compiling and instantiating Wasm, moving data in and copying results out.
  The difference must favor Wasm in at least two pairs.
- The median measured worker stage falls by at least 25% including its boundary costs.
  This guards against a lucky sequence of network reads.
- The same ground and buildings appear in both views.
  The comparison must preserve the exterior, paint, camera, detail, heights and credits.
  Check the 180° turn, return, memory and playback for regressions.

A faster loop alone does not warrant a third engine.
If waiting for sources dominates, the existing renderer returns to a sharp view from memory and the trial misses these thresholds, keep the WebGL path.
An inconclusive measurement on one machine cannot rule out a different result on another GPU.

See [the optional Rust trial](SCENERY-TRIAL.md) for the pinned toolchain, buffer comparison and cross-GPU command.

## Repeat a measurement

Run `npm ci` once.
Use a hardware-accelerated Chromium browser with Playwright.
Set `BROWSER` to its executable, or install the bundled browser with `npx playwright install chromium`.
From the repository root run

```sh
node tools/scenery-bench.mjs manhattan 1080p first --profile --repeat=3
```

The command builds a temporary local copy and serves it on loopback.
It uses the public fleet and live open sources.
It does not request a Cesium credential.
Each run starts a new browser process with a 1536 × 864 CSS viewport and a device pixel ratio of 1.
The driver may still reuse shaders.
Keep the power setting and network fixed, and compare runs with similar load.
Use a new label for each series.
Results go to `.local/qa/scenery/` or the directory in `RUNS`.

- Replace `manhattan` with `newark` or `colorado` and `1080p` with `4k` to match the other [reference cameras](PERFORMANCE.md).
- Add `--hidden` for a fresh start with the globe closed, or `--entry` for startup only.
- Omit `--profile` for comparisons without worker and WebGL call instrumentation.
  Inspect screenshots and the counts of failed requests, missing sizes and selected items before accepting a result.

## How to read the trace

All times are milliseconds.
The initial clock starts at navigation and includes the map handoff and the full camera descent.
`aircraft` is the first submitted exterior after handoff.
`ground` marks the first nonzero opacity of the world with a main selection.
`arrival` marks the end of the descent.
`detail95` is the first time 95% of the final main selection had appeared.
`near95` restricts that count to tile centers within 5.125 times clearance of the aircraft on the ground.
It is a count of selected items, so a large patch and a small one each count once.
Inspect the picture separately.
The settling time is the **start** of a 550 ms quiet period.
The camera has to be within 0.05° of its target, with complete coverage and both visible views settled.
A paused return can reuse an item from memory while still transferring some new detail.
Inspect `reuse` and the difference between consecutive cumulative `net.bytes` readings.

The optional trace aligns the worker and window clocks using their time origins.
It contains anonymous intervals and counts only.
`active` reports the union of intervals in each category.
Concurrent downloads count once in the network lane.
Compute can overlap a download, so never add the lanes.
`wall` separates worker network time, worker computation and their intersection.
In the gaps it shows message delivery, then main-thread work, then queue-only waits and a remainder.
This describes observed overlap.
It cannot predict how much time deleting an operation would save.

Resource Timing spans the start of each worker read through receipt of its last byte.
That includes browser scheduling, caches and server work.
Bitmap conversion, image readback and archive inflation are asynchronous.
Their durations can include time spent waiting for the worker to resume.
`vectorInBuildings` measures lazy feature and geometry reads within the building stage.
Subtract it from `buildings` to estimate extrusion work.
Dispatch and delivery include event-loop delay, with initial worker startup in the first dispatch.
Neither isolates a buffer copy.
The queue records time with visible work waiting for a slot, often while earlier requests are still in progress.
Draw, upload and program times measure WebGL submission and synchronous driver stalls.
Upload and shader calls can lie inside a draw.
A supported GPU timer measures the entire scene pass asynchronously.
It cannot separate hardware upload, compilation and raster time.
Missing or disjoint queries provide no GPU estimate.

Scene memory is the renderer's estimate.
Heap memory, where available, is a browser sample.
Neither measures peak physical GPU memory.
Frame intervals come from animation callbacks.
Check the draw count separately during the four-second pause and eight seconds of playback.
Playback MB per minute extrapolates the measured window.
Completed scenery responses include encoded bodies and response headers in decimal bytes.
They exclude the satellite map, application and aircraft.
Aborted responses can also transfer bytes.
