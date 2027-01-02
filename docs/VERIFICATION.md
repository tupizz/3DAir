# Checks on this Mac

The December 26–27, 2026 run used Apple M4 Pro graphics, 48 GB unified memory, Google Chrome through Playwright with Metal acceleration, Node 25.9.0 and Blender 5.2.6 LTS. The screenshots are captures of the actual local viewer. They were reviewed directly. Mobile results used a Chrome touch viewport.

## Flight engine comparison

On January 1, 2027 I tested [the same Manhattan replay at 2:12](http://127.0.0.1:5183/evaluation.html#display) in Chrome 159 on the M4 Pro with Metal and 48 GB unified memory. Each result below is the median of three fresh browser sessions. The viewport was 1536 × 864 CSS pixels. Both the Earth and the aircraft drew at **1920 × 1080** with the 1× globe visible, daylight, weather off and the same front camera.

| Engine and ground | Initial scenery | At the aircraft | Both views settled | More scenery over 8 s of playback |
| --- | ---: | ---: | ---: | ---: |
| Cesium ion (Full) with Google 3D | 215.6 MB | 4.87 s | 10.93 s | 25.0 MB |
| Open Scenery (Optimized) | 21.7 MB | 4.83 s | 13.53 s | 1.1 MB |

Time starts at navigation and includes the camera descent. Settlement starts when the camera and both scenery queues stay quiet for 550 ms. MB counts completed scenery response headers and bodies, including local ground data. It excludes the 2D map, application, aircraft and unfinished or cancelled responses. These figures cannot predict a provider bill. Two initial Open Scenery visits skipped the descent during development. I discarded those visits and repeated them with the complete camera path.

Open Scenery used about 90% fewer bytes for the initial Manhattan scene. Its worker took longer to finish and the building shapes and materials are simpler. One additional run per engine verified 3840 × 2160 buffers. Four times as many pixels did not translate into a fourfold increase in scenery traffic.

### Open Scenery archive ranges

These are observations from a busy Mac with live sources.
I did not check CPU headroom, heat, swap activity or drawing speed before and after each flight.
The tests cannot separate a change in flight time from a change in machine load or network speed.
The independent range test checks whether requests overlap.

I compared the [building reader](EARTH.md#how-much-work-fits-in-a-frame) on an Apple M5 Max with 128 GiB, Brave 159.0.8154.113 and Metal.
I used the [Manhattan and Newark replays](PERFORMANCE.md#start-with-one-turn), daylight, weather off, a 1536 × 864 CSS viewport, 1920 × 1080 buffers and the 1× globe.
Each row gives medians from three fresh browser sessions.
I reversed the order in the middle pair.
The Mac was busy, with one-minute load averages from 59 to 415 at startup.
Live sources and the camera descent varied between visits.

| Flight | Active cells, HTTP cache | Descent ends | Both views settled | Initial scenery | Turn 180° | Return | Playback median | Playback p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Manhattan | 3, default | 6.61 s | 17.08 s | 20.57 MB | 3.41 s | 0.76 s | 16.6 ms | 20.1 ms |
| Manhattan | 6, no-store | 5.54 s | 10.72 s | 20.62 MB | 3.01 s | 0.76 s | 16.5 ms | 21.3 ms |
| Newark | 3, default | 4.87 s | 8.45 s | 13.54 MB | 4.66 s | 0.76 s | 16.7 ms | 19.7 ms |
| Newark | 6, no-store | 4.95 s | 8.29 s | 13.67 MB | 4.59 s | 0.76 s | 16.5 ms | 21.8 ms |

Each return reused all 180 original Manhattan items or all 212 original Newark items, with no new scenery requests.
Both versions stopped drawing during the four-second pause.
The playback columns measure frame intervals over eight seconds.
The wait in Manhattan was shorter with the new reader in all three pairs.
One of the three Newark visits was slower, 11.25 s against 8.45 s.
Playback p95 rose by 1.2 ms in Manhattan and 2.1 ms in Newark.
Three other visits had a failed request and missing trees.
I kept those attempts out of the medians and repeated them.
Playwright lacked some size information for up to five responses per visit.
Treat those byte counts as lower bounds for completed responses.

In a separate instrumented Manhattan series, the median fell from 15.49 s to 10.99 s when only the archive requests skipped the HTTP cache.
With six cells and the same cache policy it fell to 9.01 s.
Raising the limit alone did not give that result.
I opened the replay twice in one browser session per version.
Both versions fetched 41 archive ranges again on the second visit, about 11.07 MB.
A browser that can cache those ranges could transfer more on repeat visits with this change.
Other GPUs and browsers remain untested.

### Turning at Newark

One [low approach at 348 seconds](http://127.0.0.1:5183/?replay=UAL441&t=348&elevation=8&bearing=0&weather=off&sun=day&pause=1&resolution=1080p&engine=cesium&tiles=1) per setting used the same 1080p setup. After the scene settled, both engines stopped drawing ground and requested zero scenery during four seconds of idle time. The 1× globe also stopped drawing when hidden and reopened successfully.

| Engine and ground | Turn 180° | Return to the original view |
| --- | ---: | ---: |
| Cesium with Google 3D | 51.14 MB in 4.08 s | 0.15 MB in 0.76 s |
| Open Scenery (Optimized) | 9.46 MB in 4.26 s | 0 MB in 0.76 s |

This single approach shows why Manhattan alone cannot identify a universal winner. Keep the engine choice available when testing a different route, viewing angle or device.

### Globe and switching checks

On a fresh Manhattan replay for each configuration, the **globe only** test recorded zero flight tiles before revealing the main view. While held in memory-only mode, a 360° mouse orbit and all four mouse and keyboard directions issued zero additional scenery requests. The captured area can still be coarse or incomplete. Resuming full detail requested more data in both engines.

Run `node tools/display-qa.mjs` with the local dev server, Chrome and an ion browser token that can access Google 3D. Switch between engines at the same replay instant, verify both resolutions and all four orbit directions, then cancel a switch with a delayed Cesium script. A saved Google preference and a legacy `engine=open&terrain=photo` link must both load open terrain without contacting ion or Google. Cesium ion retains Google 3D and Terrain + buildings. Recheck the [phone controls](FLYING.md#on-a-phone) with `node tools/ui-test.mjs --phone`.

## Flight rendering on main

On December 30, 2026 I compared pre-experiment main (`8627712`) with the optimized main renderer. Each number is the median of three fresh Chrome sessions per build and location, 12 sessions in all. I reversed the build order for the middle pair at each location. Both used the same recordings, daylight, weather off, automatic edges, photorealistic mode and the visible 1× globe. Both the Earth and aircraft buffers measured **3,840 × 2,160** in a 1,536 × 864 CSS viewport on this M4 Pro with Metal.

| Measurement | Newark, United 441 | Manhattan, Republic 5753 |
| --- | ---: | ---: |
| Navigation to end of camera descent | 5.49 → 5.27 s | 5.03 → 4.95 s |
| 95% of the final flight-view tiles first selected | 13.30 → 9.43 s | 6.12 → 5.56 s |
| Flight and overhead views settled | 22.66 → 17.83 s | 11.95 → 10.61 s |
| Initial transfer | 191.65 → 191.74 MB | 225.61 → 225.97 MB |
| First 180° turn settled | 6.60 → 5.07 s | 1.02 → 0.95 s |
| Return settled | 0.75 → 0.76 s | 0.78 → 0.76 s |
| Requests during return | 181 → 4 | 239 → 27 |
| Completed transfer during return | 4.28 → 0.15 MB | 7.09 → 0.95 MB |
| Ground draws / aircraft draws in four seconds at rest | 130 / 130 → 0 / 0 | 146 / 146 → 0 / 0 |
| Frames drawn per second over eight seconds of playback | 36.9 → 40.1 | 47.8 → 55.4 |
| 95th percentile animation-frame interval in motion | 50.0 → 33.4 ms | 33.4 → 33.3 ms |
| Completed transfer during those eight seconds | 20.67 → 23.49 MB | 33.90 → 34.00 MB |
| Transfer over the whole sequence | 286.27 → 285.09 MB | 279.77 → 273.76 MB |

The first view refined sooner. First-load bytes barely changed. Returning transferred less data and still took about three quarters of a second. Each Newark entry, turn and return finished with 1,325, 1,610 and 1,325 flight tiles respectively. Manhattan varied between 369 and 375 tiles at entry and return on both builds. A moving aircraft can still expose new scenery. The large percentage saving on a return to a paused location does not apply to a whole flight.

**Why playback alone can transfer more.** In a separate pair I stopped UAL441 at precisely 356 seconds and let both views finish. After turning away, the old build transferred 5.20 MB on return and another 20.97 MB in flight. The new build transferred 0.15 MB on return and 23.18 MB in flight. The combined cost fell from **26.17 to 23.33 MB**. The increase during movement persisted after the queues emptied. In a separate straight run from 348 to 356 seconds without turning first, the totals were 37.77 and 37.51 MB. These spot checks counted Google tile responses alone. They suggest that some downloads moved from the return to the next stretch of flight.

**How to read this.** Entry starts at navigation. First selection is measured on the flight camera only, using tile identities in its settled view. It approximates refinement, without evaluating image quality. Settling requires the camera to be within 0.05° of its target, no outstanding tile work, a loaded main view and an active inset with no requests needed for at least 500 ms. The timer reports the start of that quiet interval. Frame throughput counts actual Cesium draws over elapsed time. The exterior matched the ground count during playback. CDP measures decimal MB of completed Google Tiles and Cesium responses. Aborted payloads and unrelated services are excluded. Transfers in progress at a phase boundary count when they finish. Browser, network and local caching conditions vary.

**4K textures.** On this device Cesium allocated two 132,710,400-byte floating-point buffers for order-independent translucency and a 33,177,600-byte pick-depth copy. Their combined nominal size fell from 298,598,400 bytes (284.8 MiB) to zero. Disabling these features on the same settled scene changed zero pixels in the 1,536 × 864 screenshots at day, golden hour and night in both scenery modes. Screenshots before and after the four-second pause were byte-identical in all 12 sessions. These checks do not measure total GPU utilization or system memory.

**Regression checks.** The 1× [globe-only replay](http://127.0.0.1:5183/?replay=RPA5753&t=132&pause=1&sun=day&tiles=globe) over Manhattan loaded 1,141 inset tiles with the main camera disconnected. The first 184 flight tiles came from memory. Once fully refined, the inset had prepared 124 of 151 nearby tiles and 154 of 375 across the full view. In a separate Newark run with eight 90° mouse drags, both full orbits returned to all 1,325 original tiles with zero original reloads. That run reached 4,147 MiB of estimated tile memory on this Mac. Other devices may evict tiles sooner.

The 4K control check exercised four held-mouse directions and four arrow keys, wheel zoom, exterior picking, paint, clouds, water, three lighting settings, inset visibility and size, replay seek and resume, and both scenery modes. It also checked that a link carrying `terrain=layered` opens the main photorealistic renderer. The production preview passed the inset, aircraft library and flight checks. The recorded approach and synthetic rollout and climb verified that wheel contact and gear animation still work with screen depth picking disabled.

To repeat, run the dev server and execute [the browser check](../tools/flight-render-qa.mjs) from the project root. Omit `--verify` to measure an earlier build without requiring the new idle behavior. The script writes aggregate values and screenshots under the ignored `.local/qa/render/` folder. Timing is reported separately from functional assertions.

```sh
node tools/flight-render-qa.mjs newark current --verify
node tools/flight-render-qa.mjs city current --verify
node tools/flight-render-qa.mjs mountain current --verify
```

[Rendering policy](ARCHITECTURE.md#which-view-gets-the-next-request) · [Study of the walking camera and runway options](LANDING.md)

## Camera

Held-button mouse tests moved right 96 pixels, up 84 pixels, left 96 pixels and down 84 pixels in sequence. The test captured each frame before releasing the button. It checked the angle after release and repeated all four directions with the arrow keys.

| Action | Flight angle in degrees | Library angle in degrees |
| --- | ---: | ---: |
| Right | −52.00 → −21.28 | −60.00 → −33.12 |
| Up, toward the belly | +8.00 → −10.48 | +12.00 → −9.00 |
| Left | −21.28 → −52.00 | −33.12 → −60.00 |
| Down, toward the top | −10.48 → +8.00 | −9.00 → +12.00 |

For the Delta A320 test, the projected length scale grew from 815 to 26,073 CSS pixels at the 32× limit. The camera stopped moving inward at 26.81 m from the aircraft center. Lens magnification produced the remaining zoom. The focused lens and the library each reached 96×. The ordinary and focused limits do not multiply together.

The engine, windshield, tail and exit doors stayed centered when zooming toward a picked point. Shift-drag moved the focus by the requested number of pixels with under 0.4 px error on the two recorded moves in flight. Reloading the saved close-up restored the target, magnification and paused time. Double-click in flight or Home in the library restored the entire plane.

## Map to Air transition

A controlled track update from 51° to 55° crossed the switch between the two shortest paths from the north-up map to the default camera. The earlier camera moved 158.4° between two consecutive frames. The camera now follows a single continuous turn. The same test with the United repaint measured a maximum step of 8.54° in a 134-frame run. Frame intervals differ between runs.

Run `node tools/air-entry-qa.mjs` with the development server running. The check uses synthetic aircraft reports with real local rendering. It clicks a map marker, changes heading, switches the paint off and on, reloads the same flight, returns to the map and opens the plane again. It checks reduced motion separately. There was one transition per selection and no loss of graphics context. This demonstrates one reproducible source of a jump. There is no browser trace of the originally reported incident.

In a separate live regional run, a click on JetBlue JBU1245 entered Air mode once over 160 sampled frames. There were no camera reversals or WebGL context losses. The live test exposed N903JB printed on the paint while the feed reported N708JB. After the correction I checked the three JetBlue A320 kits from both sides with the reported number, a different number, a blank registration and paint switched off. A second, controlled JBU1245 flight exercised the revised kit at 3,735 ft.

The development server could also reload an entire tab when a source file changed. An isolated server received a simulated save of `src/lettering.js` during descent. Before the fix Chrome loaded a second document and displayed the map again. After the fix the camera passed through 17%, 46% and 100% in the same flight, with one document. The test also checks an idle tab, return to the map and a new connection after a save with no tabs open. This test uses [Vite’s hot update hook](https://vite.dev/guide/api-plugin.html#handlehotupdate) and affects development only.

## United 767-400ER

A controlled UAL885 report for AA44D0 matched the B764, the United kit and N76065. The second test used a different registration. The library was checked on both sides, in daylight, in darkness, and with paint disabled. Blender 5.2.6 read six windshield panels and 57 passenger windows per side with separate glazing and emission textures. Rebuilding the exterior from the original mesh and repeating the kit step produced matching file hashes. The local paint history retained the original two United reports and opened the installed finish. Both desktop and phone layouts displayed the new 3DAir wordmark and creator credit on the map.

## 3DAir livery

Open the [E175 with the 3DAir finish](http://127.0.0.1:5183/fleet.html?model=hd-e75l-3dair&reg=N761YX). The real RPA3400 flight opened in Air mode with Republic Airways and N761YX still identified. Selecting the library retained the exterior and registration. The paint request still identified Republic. The saved flight address AA477B resolved to the transponder, including when its first two letters also form an airline code.

Run `node tools/house-qa.mjs` with the development server running. In Chrome at 3840 × 2160, this checked all four mouse drags and corresponding arrow keys, daylight and night, the searchable livery picker, paint toggle, registration and reload. The A380 changed to British Airways and back. A forced HTTP 404 on United’s B764 texture kept the correct airframe, displayed the 3DAir finish and reported the unavailable file. Toggling the paint updated the notice. With the texture restored, the regular production check displayed United.

The automated render comparison loads each of the 103 fitted exteriors at 720 × 320. Each produced a different image with paint off and restored its original pixels with paint on. `node tools/airmode-qa.mjs --neutral` covers the 121 aircraft types without an airline match. `node tools/airmode-qa.mjs --all` covers the full set of selectable finishes. Those checks catch rendering failures. Visual review covered representative aircraft and angles.

## Verification results

| Check | Result |
| --- | --- |
| Node tests with full texture and binary checks | 163 passed, zero failed or skipped, including every packed shoreline cell |
| Chrome interaction runs | All nine passed, including desktop, phone layout, inspection, keyboard, held drags, wheel zoom, pan and URL restoration |
| Production preview | Built successfully. Loaded the A220 in the dark with the fan and gear between stops. Loaded scenery, flew the A320 replay, zoomed in, reset and returned to regional traffic |
| Live regional check | Selected DAL2081, N329NW, A320, over Long Island. The report showed 2,800 ft geometric altitude and 160 kt ground speed. Tested alternative scenery, paint and return to map |
| Aircraft library | 121 ICAO designators and 1,036 selectable combinations, including 103 illustrated 3DAir variants covering 79 types. All 117 base models were rendered. All 206 detailed exports passed both paint-on and paint-off browser runs |
| Air mode | 1,036 exterior and finish combinations rendered with a nonzero triangle count and no WebGL errors. A separate run covered all 121 types without an airline match |
| Illustrated schemes | 58 pairings viewed on both sides and with airline artwork disabled |
| Approach lighting | 54 Airbus A320-family exteriors checked at night on approach and in cruise |
| Blender and glTF | The generated A320 scene contained 157 objects. Bounding dimensions, rotor axes and blade radii matched the GLB to within 0.1 mm. Both fans had 36 blades. This measures export fidelity |
| Profile reproducibility | 20 aircraft rebuilt through Blender MCP. Geometry, motion and lighting files matched byte for byte |
| Model inputs | 23 Git inputs, 644 FGAddon files, the light-plane archive, 1,643 LiveSFO archive entries and 2,903 upstream files checked against their manifests. 81 manufacturer references verified locally |
| Installed packages | npm audit returned zero published vulnerabilities at the time checked |

## Missing aircraft and file recovery

The [local catalog](http://127.0.0.1:5183/requests.html) starts empty. A production preview with an isolated in-memory database exercised a real marker click, a search selection, the collapsed flight card, the library in a new tab, a phone-sized picker, the three history views, filtering, CSV export and reload. Two B350 selections produced one row with a count of two and a BE20 substitute. AS50 used a Bell 206. An LJ45 selected in the picker used a Citation CJ3. Hovering, typing, following links and reloading the library left the counts unchanged. A missing E170 paint scheme retained the E170.

A phone-sized flight check requested B733. The card kept the Boeing 737-300 identity and showed the 737-700 (B737) in the 3DAir livery. Switching paint off and on in the library preserved the substitution notice and kept the donor airline and registration hidden. The 23 selected reference exteriors allow cockpit glass, cabin windows and engine details to stay visible. In the regional samples, 887 reports selected a detailed exterior.

In the original RPA5753 case, the archive mechanism had hinges but no height metadata. The flight renderer tried to read the absent height. It now measures the original rest mesh when dimensions are missing. The [RPA5753 recording](http://127.0.0.1:5183/?replay=RPA5753&t=132&pause=1&sun=day) uses the E170 and the Delta Connection finish identified for N878RW. A separate forced HTTP 404 on `e170.glb` produced an E175 in both flight and library views. The history classified these as file errors. Restoring the file brought the E170 back.

The selection tests checked that all 2,699 classified FAA designators resolve to a local assembly, either exact or approximate. Helicopters and fixed-wing aircraft stay in their respective categories. Powered-lift aircraft and gyroplanes use a labeled estimate. The tests validate matching consistency. Visual similarity varies. An SQLite close and reopen test checked persistence. History submissions containing extra fields were rejected.

## Automatic landing gear

Open the [recorded E170 approach](http://127.0.0.1:5183/?replay=RPA5753&t=350&sun=day&pause=1&bearing=-52&elevation=-9&zoom=.89&weather=off) and press **Play**. At 350 seconds RPA5753 was just above 2,000 ft AGL with the wheels up. The gear started moving around 354 seconds and was fully down by 362 seconds. Seeking back above the threshold restored the stowed pose. **Layers → Flight data and credits** shows the inferred position.

A separate browser test recreates the reported RPA5683 conditions at LaGuardia using a synthetic position aligned with runway 04, 31 ft MSL, 35 kt and a track of 032°. The test opens directly on the strip with all three assemblies down and checks the wheel contact plane against the rendered ground. A separate synthetic departure had the gear down at 206 ft AGL, retracting at 390 ft and stowed at 660 ft. The two LaGuardia scenarios reproduce test conditions only.

With the development server running, `node tools/approach-qa.mjs` checks all three scenarios and saves screenshots in `.local/qa/landing-gear/`. `node tools/landing-gear-qa.mjs --all` loaded 323 exteriors in Chrome. It exercised extension, rollout, climb and return to the stowed pose for the 301 retractable models. The other 22 have fixed gear or skids. The 45 restored assemblies also passed tyre contact and door clearance checks on a level surface. These tests check the animation and fit. The physical gear state of the tracked aircraft remains unknown.

## Flight tracking

### Clearance and turn smoothing

On December 30, 2026 the local server made 32 successful regional requests over 62 seconds using the [Clearance plan](https://www.adsb.lol/sponsor). These were distinct snapshots of a 24 nautical mile area near New York. The median round trip was 49 ms, with 95% at or below 69 ms. Across 1,659 airborne reports the median age on receipt was 0.49 seconds and the 95th percentile was 1.04 seconds. There were no rate limits during this sample. The responses omitted both roll and track rate on every report, and 1,628 also lacked a true heading. Clearance responses in this test did not include a remaining quota count.

Of the aircraft initially at 140 kt or more, 27 had continuously advancing positions in all 32 snapshots. Replaying the same data at 100 ms steps isolated the motion change from the request interval. Peak displayed heading speed fell from 23.08°/s to 5.36°/s. On JBU471 a 31° heading stayed frozen through a turn across north and then disappeared. The new response preserved the turn without the large jump. Across the 27 tracks the 95th percentile horizontal deviation from the interpolated source reports fell from 23.86 m to 14.79 m. These results describe this sample. Receiver coverage, the actual flight path between reports and the aircraft’s physical bank remain uncertain.

A live Chrome check followed RPA3400 with seven successful follow requests at a two-second target interval. **Layers → Flight data and credits → Rendering and signal** showed the active schedule, report age and bank estimate. A simulated provider also verified anonymous fallback, rate limits, duplicate coordinates with new timestamps, a lost signal, recovery, a stationary aircraft and a measured zero roll. The built browser files and local configuration response were checked for accidental exposure of the server key.

### Replay measurements

The previously fixed 20-second interval and the interpolation both affected speed. With two consistent 200 kt reports, the old animation slowed to about 1 kt just after the second fix, accelerated to about 328 kt, then settled. Blending the position correction into a continuing flight path held 200 kt throughout the same test. A repeated fix with a slightly different reconstructed timestamp keeps its age. Missing speed and track can be estimated from successive positions.

The [local tracking test](../tools/follow-bench.mjs) samples the eight archive curves every 100 ms. Its simulated provider returns one position 600 ms behind each poll. With the new correction and interval policy none of the eight displayed a reverse step. The table shows the 394.7 s Newark recording. A near-stop means displaying less than one tenth of the reference speed while the recording reports over 80 kt. A reversal means a step over 0.5 m/s in a direction more than 90° from the recorded track. Position error is horizontal distance from the interpolated recording. The experiment cannot establish the true trajectory between observations.

| Newark run | Simulated polls | Near-stopped | Reversed | Median error | 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous correction and 20 s polling | 19 | 27.5 s | 4.8 s | 17 m | 298 m |
| Moving correction and 20 s polling | 19 | 21.3 s | 0 s | 17 m | 362 m |
| Moving correction and adaptive polling | 96 | 0.2 s | 0 s | 4 m | 31 m |
| Anonymous, sparse sensors | 78 | 2.6 s | 0 s | 5 m | 50 m |
| Clearance, sparse sensors | 197 | 0 s | 0 s | 3 m | 26 m |

Both sparse runs omit true heading, bank and turn rate. The Clearance schedule avoided near-stops and reversed steps on all eight recordings. The per-flight 95th percentile horizontal errors ranged from 6 to 28 m. Peak heading speed was 4.57°/s and peak bank change was 7.2°/s.

One real New York query returned 222 airborne positions in 154 ms. The median source age was 0.24 s, with a 40.3 s maximum. Four reports for EDV5459 arrived 0.51 to 0.85 s after the position timestamps. The short check confirms that fresh regional reports are possible. Other aircraft on the same plan may have missing or old [receiver coverage](https://www.adsb.lol/docs/ads-b-faq). A separate browser fixture exercises lost coverage, recovery by the same Mode S address, HTTP 429 with a retry delay, a confirmed ground report and a stale signal. The [anonymous request allowance](https://www.adsb.lol/docs/open-data/api) runs down faster on final approach.

A second New York check used the same 24 nautical mile radius as a followed flight. The local API returned 41 aircraft in 177 ms. The median report age at arrival was 0.44 s and the oldest was 2.82 s. The response included the remaining request count. Both samples were single queries and cannot establish long-term coverage or a guaranteed update rate.

## Turning over cities

### Terrain continuity during close zoom

Run `node tools/terrain-seams-qa.mjs` with the development server running. It uses two position reports for JA870J over Queensland, adapted from the [adsb.lol](https://www.adsb.lol/) trace under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The test substitutes these fixes in its own browser page. It holds new scenery requests while rotating to four downward views. Then it restores streaming, plays the track and tests mouse drags in all four directions, hover and wheel zoom. Captures go to `.local/qa/terrain-seams/`.

In the view above the right wing at approximately 40,513 ft MSL, switching between mixed and complete replacement groups with the same camera and resident data reproduced and removed the grid. The mixed view contained 18,462 pixels close to the shader’s horizon colour in the Earth buffer. The complete view contained zero. There was no visible horizon in this test. All four fixed views had zero matches after the change. The flight test also covered the live 787-9 at 3840 × 2160 with the overhead view open, closed and reopened.

A separate Chrome check measured fresh 1376 × 810 CSS windows at a 3440 × 2025 drawing resolution, with the 1× globe. Measurements include a paused 11-second view and 5.5 seconds after a 57° turn. Data figures count completed Google tile transfers from browser resource timing. The observation window includes loading, so these are individual runs rather than sustained performance estimates.

| View | Data with mixed levels | Data with complete groups | Average fps before the turn, mixed → complete |
| --- | ---: | ---: | ---: |
| Queensland, 787 wing | 55.3 MB | 60.0 MB | 45.4 → 45.9 |
| Manhattan, RPA5753 | 244.5 MB | 253.0 MB | 36.5 → 38.8 |
| Newark, UAL441 | 157.5 MB | 185.2 MB | 36.1 → 38.3 |

The Queensland view settled on 332 tiles in both runs. The Newark run still had pending requests at the end of each window. Keeping replacement groups together can cost more bandwidth, particularly near the ground. It leaves the main camera resolution, the target detail and the globe radius unchanged.

### Streaming by altitude

The visible overhead camera defaults to **1×**, with a nominal radius of 375 m to 43 km. Use `globeRadius=2` for the wider 750 m to 86 km view. The optional view covers four times the area on a plane. Elevation changes and the curvature of the Earth affect the footprint on real terrain. The inset size, main flight camera and live search radius stay the same. The option only applies to the selected flight.

In a production preview of RPA5753 at 132 seconds, the default globe showed a 5.4 km radius. The explicit 2× link showed 10.8 km. With the default radius, the return after a 180° turn reused 416 of 416 counted tiles and reloaded zero of them. The viewer still reported 5.1 MB of return data. Other requests can continue while previously visible tiles remain resident. Counts vary with camera position, tile refinement and available memory.

At 2× the [overhead camera](../src/overhead.js) doubles the tangent of its half angle at the same camera height. With the new sampling target, the lens change alone preserves the earlier detail at any given distance. In Google 3D the globe keeps that sampling within 300 m of the ground, then gradually relaxes the outer detail as the plane climbs. It uses the ground clearance when available, otherwise the scene altitude. A second adjustment takes effect from 1,800 m to 5,300 m. The descent reverses both. This depends on height, so low flights over a city or a ridge get the same treatment as an airport approach.

The distance adjustment uses Cesium's screen-space error in the globe's synchronous traversal. The renderer computes one density per scene for the flight camera. We preserve that value and restore it even after a failed globe draw. On a version without the internal density field, the globe uses its regular projection without this efficiency adjustment. The main view keeps its original resolution, geometric error thresholds and zoom controls. The app still draws only the two visible views. It does not request Street View, save new copies of tile data or sweep invisible angles.

#### What the renderer actually loaded

The [streaming audit](../tools/tile-detail-qa.mjs) used fresh Chrome sessions on a Mac with a 1512 × 875 viewport, a 3780 × 2187 drawing buffer, a daylight override, original recorded weather and the globe open. Each run starts during the map handoff and stops after both views have settled. The camera stays at one heading after entry. The network column is Chrome's total Google 3D transfer for that run, including JSON metadata. Counts include every loaded generation with triangles, including intermediate levels, even if it was later evicted. A selection is a Cesium visibility event. Haze, cloud and nearer geometry can still obscure the corresponding pixels.

| Replay | Radius | Google 3D | Meshes loaded | Selected by flight, including shared | Globe only | Neither view | Under 100 m |
|---|---:|---:|---:|---:|---:|---:|---:|
| DAL988 at 180 s, Blue Ridge | 86.0 km | 119.8 MB | 2,638 | 921 | 1,348 | 369 | 0 |
| UAL1558 at 605 s, Sacramento area | 72.4 km | 82.7 MB | 2,405 | 893 | 1,156 | 356 | 0 |
| DAL1226 at 0 s, Atlanta | 27.2 km | 240.5 MB | 2,726 | 925 | 1,493 | 308 | 0 |
| RPA5753 at 132 s, Manhattan | 10.8 km | 268.6 MB | 2,664 | 671 | 1,509 | 484 | 0 |
| UAL441 at 348 s, Newark | 1.16 km | 258.5 MB | 5,351 | 1,870 | 3,253 | 228 | 4,071 |

Under 100 m refers to the diameter of the tile's bounding sphere. It is a proxy for geographic extent, not the size of objects within the imagery or a street-level resolution measurement. Every measured cruise mesh over the Blue Ridge and the Sacramento area had a bounding diameter over one kilometer. At Newark, at a clearance of roughly 128 m, smaller tiles were common. Google supplies textured meshes, so the app selects levels of detail for whole tiles. It cannot remove a car embedded in a road surface before download.

The globe-only column covers content selected by a visible second camera. Some of it becomes useful on a turn. In the Sacramento-area replay, 177 of the 356 meshes never selected by either view were parents of visible descendants. Related pieces can also be required for continuous replacement groups. Skipping too many intermediate levels previously caused visible breaks in the skyline. JSON hierarchy traffic was substantial. For example, 52.4 of 119.8 MB over the Blue Ridge was JSON. Loading only building textures would not remove that cost.

At the same 2× radius, applying distance falloff and adjusting the batch timing took the Blue Ridge run from 158.7 MB to 119.8 MB and Manhattan from 387.7 MB to 268.6 MB. The settled primary selections stayed at 604 and 405 tiles respectively. The corresponding combined readiness times, including the measurement's quiet period, went from 21.1 to 11.5 s and 22.8 to 15.3 s. Independent runs vary with network and device load. Low approaches still take longer. In one Newark run the flight view reached 1,325 tiles in about 13 s and both cameras settled in 46 s.

The 2D geowatch satellite renderer suspends after the transition. In Google 3D the terrain surface, alternate imagery and OSM Buildings are off. Terrain height checks can still run along the aircraft track. These used 0.06 MB of terrain tile data over Manhattan and 0.12 MB at Newark. They did not run in either high-altitude test. Optional place labels may need additional heights. After dark the lighting shader also uses road vectors for lighting. Water, clouds, light fields and 3D aircraft are separate from Google 3D traffic.

The largest controllable cost in these fixed views was having the overhead camera open. In regular Air mode the two cameras share the same Google tileset. Each row below uses the same paused aircraft, flight camera and drawing buffer, with one fresh Chrome session per setting. The totals cover Google 3D only, through the end of refinement. The flight tile count is the final selection in every setting. Repeats can vary, particularly during entry.

| Location | Globe closed | Globe at 1× | Globe at 2× | Final flight tiles |
|---|---:|---:|---:|---:|
| Newark | 110.5 MB | 182.5 MB | 258.5 MB | 1,325 |
| Manhattan | 83.1 MB | 222.7 MB | 268.6 MB | 405 |
| Blue Ridge | 49.2 MB | 93.4 MB | 119.8 MB | 604 |

Press **O** to close the globe before opening the next flight. This suspends the secondary pass. The main view still streams new terrain during flight. Press **O** again or select **360°** to restore the globe. This choice persists in the browser. Closing the globe after it loads cannot undo the initial transfer.

#### Streaming in motion

Separate runs started at the same positions, waited for both cameras to settle, played each recording for 20 seconds without a manual turn and paused again. Each transfer below includes the requests that finished after the second pause, until both views settled. The starting load is excluded. The plane was allowed to turn and descend according to the recording. Counts track actual loaded instances. Reloads after eviction are new instances.

| Replay | Travel | Extra Google data at 1× | Extra Google data at 2× | Globe-only meshes later used by flight at 2× | Previously unselected meshes later used by either camera at 2× |
|---|---:|---:|---:|---:|---:|
| UAL441 · Newark | 1.4 km | 71.9 MB | 80.7 MB | 1,861 | 71 / 230 |
| RPA5753 · Manhattan | 2.8 km | 101.0 MB | 104.5 MB | 141 | 150 / 488 |
| DAL988 · Blue Ridge | 4.0 km | 6.5 MB | 5.2 MB | 36 | 16 / 348 |

Over Newark, 46.6 MB arrived during the 2× flight and 34.2 MB after pausing. The flight view showed 1,235 tiles on pause and 1,236 at the end. The overhead view continued refining. At this viewpoint and height, the 2× globe had reached its minimum 750 m radius. Tile memory reached the 3,072 MiB steady target, with 1,644 evictions and five mesh reloads across the entire run. The same 20 seconds over the Blue Ridge did not evict any tiles. Traffic varies with time, location, camera movement, other browser activity and available memory. These short replay segments cannot predict a full flight's consumption.

#### What doubling the radius changes

The [globe-only experiment](../tools/globe-only-qa.mjs) separates the two cameras. Each pair starts in two fresh browsers, loads just the overhead view, pauses Google 3D streaming, then reveals the aircraft. All six previews used only resident tiles, and Chrome counted zero Google tile requests during the hold. After releasing the hold, compare the fully refined flight tiles against what was already in memory. The inner circle and outer ring use the same physical distances in both runs. The ring starts at the old radius and ends at twice that radius. The whole view includes the horizon beyond the ring.

| Flight | Radius | Globe time | Globe transfer | Exact in original circle | Exact in outer ring | Exact in whole view | Extra data for full view |
|---|---:|---:|---:|---:|---:|---:|---:|
| UAL441 · Newark | 580 m | 16.0 s | 111.3 MB | 311 / 311 | 97 / 454 | 408 / 1,325 | 65.2 MB |
| UAL441 · Newark | 1.16 km | 20.0 s | 203.7 MB | 311 / 311 | 255 / 454 | 619 / 1,325 | 47.5 MB |
| RPA5753 · Manhattan | 5.4 km | 8.9 s | 209.5 MB | 132 / 177 | 31 / 53 | 165 / 405 | 8.1 MB |
| RPA5753 · Manhattan | 10.8 km | 11.0 s | 257.9 MB | 132 / 177 | 53 / 53 | 206 / 405 | 5.7 MB |
| DAL988 · Blue Ridge | 43 km | 6.3 s | 60.7 MB | 119 / 119 | 29 / 68 | 148 / 604 | 26.4 MB |
| DAL988 · Blue Ridge | 86 km | 8.8 s | 93.5 MB | 119 / 119 | 68 / 68 | 205 / 604 | 19.6 MB |

Time includes a quiet period and screenshot capture. Transfers count completed responses in Chrome using decimal MB. The viewer reports browser resource timings which can differ slightly. The 2× previews showed 681, 230 and 228 tiles respectively before refinement. The final flight camera may choose different tiles or draw children of those tiles. These are counts of different-sized tiles. They do not measure screen area or percentage sharpness. An additional 14 camera poses over Manhattan used only the globe's tiles in each run.

[Run Newark at 1×](http://127.0.0.1:5183/?replay=UAL441&t=348&bearing=0&elevation=8&pause=1&sun=day&tiles=globe&globeRadius=1) or [run the optional 2× view](http://127.0.0.1:5183/?replay=UAL441&t=348&bearing=0&elevation=8&pause=1&sun=day&tiles=globe&globeRadius=2). Wait for **Ready** and **0 flight tiles**, then press **Show flight view**. Compare the paused view from several directions before selecting **Load full detail**. Normal Air mode can be used while both cameras refine.

#### Memory during turns

On a desktop reporting at least 32 GB of memory and six logical processors with a fine pointer, the 2× globe shares the existing 4,608 MiB orbit reserve. With the globe visible the steady target is 3,072 MiB and the turn target is 3,840 MiB. Hiding it or using 1× returns to the previous steady and turn targets. These are Cesium targets with separate overflow, not preallocated GPU memory. Smaller devices retain their prior budgets. With a short screen side up to 540 CSS pixels and a turn budget of at most 1,792 MiB, the expanded globe starts at 65% of its desktop sampling target. Its diameter and the main view are unchanged.

In the two-circle Newark test, the 2× run preserved all 1,325 initial tiles on both returns with no evictions. Peak sampled tile memory was 4,151 MiB. The initial transfer rose from 185.6 MB at 1× to 259.4 MB at 2×. The first orbit needed 127.7 MB instead of 180.4 MB, the second 14.7 MB instead of 20.2 MB. Over startup and both turns, the wider setting used about 16 MB more overall. The two runs used the same eight held mouse drags. At intermediate headings the time spent loading and the number of final tiles visible can differ.

In the separate 180° test over Newark the wider globe contributed 516 tiles to the settled opposite view. Turning back restored all 1,325 original flight tiles with zero original reloads. That return still used 2.8 MB of Google data. Over JFK, Chrome emulating a 390 × 844 phone used 211.5 MB on entry and retained all 208 original flight tiles on return with 1.1 MB of return traffic. Actual mobile hardware was not tested. With the Newark replay moving during the turn, only 367 of 1,019 original tiles were visible again, despite zero original evictions. The aircraft had moved into a new part of the approach.

### Globe-only and return tests at the default radius

These historical measurements use the 1× radius that is now the default. Run the globe-only test without an override for 1× or set `RADIUS=2` for the wider view.

The [Manhattan test](http://127.0.0.1:5183/?replay=RPA5753&t=132&pause=1&sun=day&tiles=globe) opens with the overhead camera alone. The regular flight camera is absent from the tileset traversal. Wait for **Ready**, then choose **Show flight view**. In the paused replay this holds the current Google 3D tiles in view while preventing new Google tile requests. Orbit, then choose **Load full detail** to let Cesium refine the view. Press **T** to close the panel at any time after reveal. Resuming the replay also releases the hold.

The [independent check](../tools/globe-only-qa.mjs) counted Cesium passes, content requests and tile instances from the start of the page, plus completed responses in Chrome. Both runs had zero flight-camera passes, content requests and selections before reveal. Both used the same tileset after reveal. The Manhattan test covered 14 additional bearings and elevations without a new Google 3D request during the hold.

| Paused replay | Globe radius | First view from memory | Exact nearby tiles after refinement | Exact tiles in whole view | Additional tiles with a coarser preview | Initial + extra Google data |
|---|---:|---:|---:|---:|---:|---:|
| RPA5753 at 132 s | 5.4 km | 197 / 197 | 132 / 177 | 165 / 405 | 237 | 209.5 + 8.1 MB |
| [UAL441 at 348 s](http://127.0.0.1:5183/?replay=UAL441&t=348&bearing=0&elevation=8&pause=1&sun=day&tiles=globe) | 580 m | 443 / 443 | 311 / 311 | 408 / 1,325 | 916 | 111.3 + 65.2 MB |

Nearby tests each tile's bounding center against the ground disk at reveal. Exact means the same loaded instance, including intermediate levels the globe loaded. A coarser preview requires a parent of that tile drawn in the last held view. These are counts of varying-sized tiles. They do not measure screen area or image quality. A high count alone can conceal a large gap.

In the earlier preview, individual fine tiles could sit beside an extremely coarse parent. Entire strips of Midtown looked gray and towers appeared to cut through the surface. The overhead camera now uses complete replacement groups. The flight pass retains its independent priorities. Matching the same Manhattan camera in the earlier run cost 168.5 MB for the globe and another 12.8 MB for the full view. The extra initial data buys more continuous coverage. A 30% wider trial with a 136° lens and 1.45 times the globe detail target took 274.6 + 6.7 MB, with 180 of 405 exact tiles. Keeping the original lens and matching the ground sampling over that larger area took 301.2 + 6.9 MB for the same 180 matches. These trials preceded the 2× update.

For the [return check](../tools/roundtrip-qa.mjs), pause the replay, press **T**, choose **Turn 180°**, wait for the other view and select **Return**. The inspector compares the first flight selection with the current one. Reloading a tile after eviction gives it a new identity. **From globe** during the outward turn counts tiles selected exclusively by the globe at the start of the experiment. These numbers differ from **Last turn**, which tracks tiles newly seen by the main camera.

| Same paused position | Original tiles reused before | Original tiles reused after | Repeated first-leg transfer before | Repeated first-leg transfer after |
|---|---:|---:|---:|---:|
| Manhattan | 299 / 405 | 405 / 405 | 1.9 MB | 0 B |
| Newark | 365 / 1,325 | 1,325 / 1,325 | 71.1 MB | 0.47 MB |

These are individual Chrome runs at 1512 × 875 CSS pixels and 3780 × 2187 drawing buffers on the M4 Pro. The turn lasted six seconds over Manhattan and ten at Newark. Manhattan had 12 seconds to load before the earlier turn and 15 seconds before the updated turn. Newark had 18 seconds in both. The network check compares completed Google requests against the first leg using transient identities. It keeps only aggregate measurements. New views and levels of detail still use the network. The in-app transfer readout counts browser-reported Google traffic, including any requests completed while turning. A plus means some sizes were unavailable. A dash means the total is unknown. A warm HTTP cache can show much less than a fresh browser session.

Returning to a view and turning to a new one benefit from different changes. In a separate pair of runs with the overhead globe closed, both locations still retained every original flight tile on return. Keeping the globe visible prepared extra ground for the first turn. In Manhattan the turn needed 10.3 MB with the globe visible and 22.1 MB with it closed. The initial transfer rose from 83.5 MB to 222.7 MB. Newark needed about 77 MB on its first turn either way. The regular view gives the flight camera priority during entry and turns. The inset draws batches of new detail as it arrives and continues tracking the plane between passes.

On the Newark return all 1,325 original visible tiles stayed loaded. The first sample with 90% of the original tiles visible again came at 384 ms, compared with 4,053 ms earlier. This measure includes any original tiles that had to reload. Chrome reported 5.0 MB of Google transfers on this leg, including eight requests totaling 0.47 MB that matched first-leg requests. The first leg also includes overhead tiles and intermediate levels. Earlier repeats with the new memory policy measured no first-leg bytes on return. Transfer size and time vary with the run.

For a moving UAL441, just 353 of 1,313 starting tiles were still visible at the end of the final return despite zero original evictions. During the turn and return the plane also traveled along the approach. The camera redraws each frame. Rendering a frame does not imply downloading the surface again.

[Google 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles) are streamed for the visible cameras. The app uses [Cesium's active tile cache](https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html#cacheBytes) and normal HTTP handling under the [Google tile policy](https://developers.google.com/maps/documentation/tile/policies). There is no custom disk cache or speculative sweep of hidden views. The [memory policy](../src/scenery-memory.js) uses device hints to give recent turns more room for 45 seconds. On the test Mac the normal target is 2,304 MiB and the turn target is 3,072 MiB, plus Cesium's overflow. These are estimated tile budgets, separate from the rest of the app's memory. On touch and unknown devices the combined target and overflow stay at 1,728 MiB. Rapid evictions followed by reloads can relax only the globe's finest detail. A 390 × 844 Chrome test over JFK at 170 s initially reloaded 6,923 tiles in 25 seconds while paused. After adapting, one repeat stopped at 201 reloads by 13 seconds. Device tests emulate a small screen and the lower tile budget on the Mac.

On desktops reporting at least 32 GB of memory and six logical processors with a fine pointer, turning into a third distinct view near the same aircraft position can temporarily extend that target to 4,608 MiB. This applies when the aircraft is less than 1,720 m above ground. The three directions must be more than 60° apart, with the two previous views settled. The target tapers by 32 MiB every half second after 45 seconds. Cesium uses this room as needed. The phone budget is unchanged. If the globe has backed off detail after repeated evictions, it can recover a step when the aircraft leaves that area and the churn stops.

The [full-circle test](../tools/orbit-return-qa.mjs) used eight held mouse drags of 90° each around UAL441. The first orbit stopped for roughly five seconds at each heading, the second for about two and a half. With a fixed 3,072 MiB turn target, only 426 of 1,325 original visible tiles survived the first circle and 395 survived the second. The new policy kept all 1,325 for both returns. Sampled tile memory reached 3,973 MiB. Total Google data during the second circle fell from 161.9 MB to 20.2 MB. This includes new detail and intermediate views. These totals cover a different camera path from the single 180° test.

With the development server running, each command below starts a fresh browser. These checks use provider traffic. The first can be run with `RADIUS=1 SKIP_LEVELS=1` for the older overhead selection or `RADIUS=1 LENS=136,1.30,1.45` for the earlier wider experiment.

```sh
ORBIT=1 node tools/globe-only-qa.mjs test-ny ny
RADIUS=1 ORBIT=1 node tools/globe-only-qa.mjs test-ny-original ny
node tools/globe-only-qa.mjs test-newark ewr
node tools/globe-only-qa.mjs test-ridge hill
node tools/tile-detail-qa.mjs traffic-ridge hill 45 on
node tools/tile-detail-qa.mjs traffic-ny ny 45 on
node tools/tile-detail-qa.mjs traffic-newark ewr 70 on
node tools/tile-detail-qa.mjs traffic-newark-original ewr 70 1
node tools/tile-detail-qa.mjs traffic-newark-closed ewr 70 off
ADVANCE=20 node tools/tile-detail-qa.mjs travel-newark ewr 90 on
PANEL=1 node tools/roundtrip-qa.mjs trip-ny ny on paused auto 1512x875 15 6 5
PANEL=1 node tools/roundtrip-qa.mjs trip-newark ewr on paused auto 1512x875 48 10 6
PANEL=1 node tools/roundtrip-qa.mjs trip-phone jfk on paused auto 390x844 18 6 5
PANEL=1 node tools/roundtrip-qa.mjs moving ewr on moving auto 1512x875 9 4 5
node tools/orbit-return-qa.mjs four-views ewr
node tools/tile-activity-qa.mjs
```

### Earlier one-way tests of the overhead camera

The earlier Google view looked down using an orthographic lens and a 512 × 512 buffer. Its tiles were often coarser than the ones required after turning. Terrain + buildings used a separate flat satellite map. That map could not contribute 3D terrain. The new [overhead view](../src/overhead.js) uses a north-up perspective camera and an 896 × 896 render target in the same Cesium scene for both sources. The aircraft is drawn separately from the active model. The visible coverage follows altitude above the ground. Sharp turns give priority to the main view. The overhead image moves with the aircraft between full redraws.

The [reuse check](../tools/reuse-check.mjs) marked tile objects seen by each camera. A match means the overhead camera had selected that exact tile before the turn, it had never appeared in the main view and it stayed resident. Eviction removes the mark. A coarser parent is never counted as a match for a sharper child. The test only saves aggregate data and screenshots of the application. The following single-frame counts were taken about 1.9 seconds after turning.

| Replay and view | Nearby tiles reused | Whole view reused | Google data before + after turn | Mean fps after turn |
| --- | ---: | ---: | ---: | ---: |
| Hudson, circle closed | 0 / 88 | 0 / 275 | 87 + 22 MB | 34.0 |
| Hudson, previous circle | 18 / 88 | 20 / 275 | 155 + 25 MB | 36.3 |
| Hudson, new circle | 68 / 88 | 68 / 275 | 197 + 11 MB | 33.1 |
| Hudson, moving | 79 / 96 | 79 / 285 | 227 + 26 MB | 40.2 |
| Philadelphia, moving | 142 / 257 | 142 / 509 | 149 + 75 MB | 30.4 |
| Newark, moving, circle closed | 0 / 125 | 0 / 309 | 116 + 48 MB | 37.2 |
| Newark, moving, circle open | 17 / 162 | 17 / 360 | 123 + 47 MB | 36.2 |

These are individual runs in fresh Chrome sessions on this Mac with a 1512 × 875 viewport, 3780 × 2187 drawing buffers and automatic terrain edge smoothing. The near set uses tile bounding centers within a horizontal radius of 5.125 times aircraft clearance plus 340 m, with a 775 m minimum. For the [paused Hudson flight](http://127.0.0.1:5183/?replay=RPA5753&t=132&pause=1&sun=day&bearing=-52&elevation=8) that was about 6.6 km. The turn was 180° after ten seconds. The open view received an extra 110 MB before that turn and 11 MB less afterward. The estimated Cesium tileset memory peaked at 1,344 MiB with the new circle and 702 MiB with it closed. The traffic numbers cover completed responses from the Google tile host starting at page load, with a little under four seconds of observation after the turn plus screenshot time.

The Newark run started at 348 seconds of UAL441, flew for nine seconds and turned 160° at about 87 m above the ground. At 0.34 s, 72 of 91 nearby tiles had already appeared in the circle. At 1.89 s that fell to 17 of 162. By 3.82 s it was 1 of 164. The aircraft moved and finer tiles arrived. At the same time the runway in the distance still sharpened gradually. A slow connection can leave both cameras waiting. The visible circle cannot guarantee a completely resolved skyline in every direction.

To see this in the app, orbit at least 8° and open **Layers → Flight data and credits → Rendering and signal**. **Last turn** counts unique tiles newly seen by the main view across the turn and the next 500 ms. The numerator is how many it could use from the circle. This cumulative measurement differs from any one row in the table. Looking back over ground the main camera has already seen can legitimately give zero new tiles.

The two globe views keep separate selection histories for Cesium World Terrain. In an early rapid-turn trial the main view fell back to a single level-4 terrain tile while the overhead view stayed sharp. Repeating the five-direction trial after sharing the visible ground kept at least nine terrain tiles in the main selection and its highest selected terrain level at 12 or above over Manhattan. A repeat on the moving Newark approach also kept the ground visible. These quadtree checks are separate from the Google measurements.

The 3D terrain and lighting checks included two scenery switches each on RPA5753, DAL1226 and UAL441. The first implementation could intermittently dismiss the circle on a switch. Repeating all six switches after routing lighting computations through the scene succeeded. Sharp ground imagery can still arrive later than the initial view, especially near touchdown.

### Earlier timing tests

These runs predate the perspective camera. The original build also differed in edge sampling and request scheduling. The whole change in timing cannot be attributed to the overhead view.

In the December 27 camera tests, a 1512 × 875 CSS window produced two 3780 × 2187 drawing buffers with 4K rendering on. Each run opened the recorded approach, flew for seven seconds, then turned three times. The camera inspected 12 directions in the lower part of the main view about every 140 ms. The detail time is the first sample after 300 ms with projected tile error of at most 12 CSS pixels on 11 of those directions. This is a geometric proxy. It cannot measure photographic sharpness. Frame rates cover the first turn and the next 3.2 s. Transfers count all Google responses in the run of about 17 seconds.

| First turn | Frame rate | Detail time | Google transfers |
| --- | ---: | ---: | ---: |
| Newark before these changes | 36.0 fps | 1.71 s | 180 MB |
| Newark with overhead view | 47.9 fps | 1.01 s | 233 MB |
| Newark with overhead closed | 52.1 fps | 1.07 s | 178 MB |
| Philadelphia before these changes | 36.7 fps | 1.32 s | 192 MB |
| Philadelphia with overhead view | 42.7 fps | 0.33 s | 218 MB |
| Philadelphia with overhead closed | 42.2 fps | 0.58 s | 223 MB |

In a second set of turns Newark took 0.92 s with the overhead map (40.5 fps, 214 MB) and 1.11 s with it closed (37.6 fps, 203 MB). Philadelphia took 0.36 s with the map (35.0 fps, 212 MB) and 0.69 s with it closed (43.6 fps, 209 MB). The two runs at each site showed a shorter wait for nearby geometry with the map open. Frame rates and transfer volumes varied in both directions.

These are individual measurements. The original runs used 4× terrain multisampling. The later runs used **Auto**, the new request priorities and water reflections. Only the last two configurations per city isolate the inset. Network variation and the extra camera can also delay fine detail. The inset covered the nearby ground at map scale and could share resident tiles when turning. It never guaranteed that high resolution façades around the horizon were ready. The updated runs had no tile or WebGL errors. Separate 3840 × 2160 native-window trials retained 4× multisampling. The first turn gave 37.0 fps at Newark, 34.6 over the Hudson and 35.6 near Philadelphia.

The [CRJ900](http://127.0.0.1:5183/fleet.html?model=crj900-dal-rb&dark=1&gear=1) now uses the two wing-root lamp covers. The upstream cockpit-only emitters were several metres outside the exterior. Only a fully extended nose gear shows the nose light. The four airline finishes were checked with gear both up and down, and EDV5459 was also viewed live in daylight.

The [operator lettering check](../tools/operator-qa.mjs) projected the port door label from each texture into the library camera. In four close-ups the E170 and E175 named Republic Airways and the two CRJ900 examples named Endeavor Air and SkyWest Airlines. Changing to the base finish removed the label. Switching back restored it. With no operator supplied, the original donor label stayed cleared. The separate small mask in [lettering.js](../src/lettering.js) sharpens both lines without enlarging the fuselage atlas. A 3840 × 2160 replay capture of RPA5753 also showed Republic Airways beside the door.

The [overhead test](../tools/overview-qa.mjs) checked the camera position against the paused aircraft, down and north axes, four cardinal clicks, the center click, enlargement, keyboard directions, the O shortcut, the 360° button, the saved preference across a reload, both scenery sources, night lighting and a magnified view. A deliberate failure during the secondary pass restored the original camera, command list, credits, resolution and request limits. The primary view continued rendering and the button reopened the inset. Closing the dial stopped all overhead passes. The built preview also exercised both controls. A separate [touch test](../tools/overview-touch.mjs) covered the same buttons, orientation and paint switching on emulated 320 × 568, 390 × 844 and 844 × 390 screens.

## Graphics API

Chrome launched without graphics switches for the turn and renderer comparisons. It reported the M4 Pro through ANGLE Metal for both high-performance WebGL 2 contexts. The browser chooses the device under its [power preference policy](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext#powerpreference). No user browser settings were changed.

The [renderer test](../tools/renderer-check.mjs) used the same 57-mesh CRJ900 with 35,588 triangles, native glTF materials, a 2048 px shadow map and 4× sampling in a 3840 × 2160 buffer. The sequence was WebGL 2, WebGPU, WebGPU, WebGL 2. Each completed a warmed-up orbit at the test environment’s 60 fps ceiling with a 95th percentile frame interval of 16.7–16.8 ms. The WebGPU backend was verified directly. This measures a standalone exterior and cannot distinguish spare capacity above 60 fps. It excludes custom exterior shaders, atmosphere, imagery, the inset and network traffic. CesiumJS 1.148.1 uses WebGL here. See [Cesium’s WebGPU issue](https://github.com/CesiumGS/cesium/issues/4989) and the [Three.js migration guide](https://threejs.org/manual/pages/webgpurenderer) for the material work needed before a full comparison.

The optional throughput check repeats the sequence on two models. Each run first measures 4.6 seconds of normal display after warm-up, then submits another orbit of 128 renders in eight groups of 16 without waiting for display refresh between draws. A WebGL fence or WebGPU queue completion is awaited after each group. All eight normal orbits reached 60 fps.

| Aircraft | Meshes | Triangles | WebGL 2 per render | WebGPU per render |
| --- | ---: | ---: | ---: | ---: |
| CRJ900 | 57 | 35,588 | 1.22–1.25 ms | 0.84–0.88 ms |
| 777-200 | 130 | 329,908 | 1.52–1.54 ms | 1.01–1.06 ms |

These are elapsed times per render within each group, including command submission, execution and synchronization. WebGL completion is polled after approximately 1 ms between checks. WebGPU signals completion with a promise. These costs differ and the measurements omit presenting every image. They cannot directly predict savings for the fully shaded aircraft in Air mode.

The [full-scene check](../tools/scene-check.mjs) held the E170 replay over Manhattan at 132 s with a 1920 × 1080 CSS window and two 3840 × 2160 buffers. The ground used 4× multisampling. Both cameras remained visible, the tile selection stayed unchanged for five overhead redraws before sampling, and each reading ended with the scene loaded. The test page skipped one draw call at a time while the app kept running the same update loop. Each interval followed 950 ms for the change to settle and lasted at least 3.1 s. The order was full, skip aircraft, skip scenery, full, skip scenery, skip aircraft, full.

| Draw calls active | App frames per second |
| --- | ---: |
| Full scene | 32.9, 34.3, 34.3 |
| Skip the Three.js aircraft draw | 36.9, 35.6 |
| Skip the Cesium widget render | 60.0, 60.0 |

The Cesium call includes scenery, the atmosphere and the overhead pass. The result identifies the more expensive part of this scene even after streaming settles. It cannot predict WebGPU performance for a complete flight or measure a single tile’s network delay. Both WebGL contexts returned zero errors after normal drawing resumed.

## City streaming

The following entrance measurements predate the optional overhead camera. They document the earlier changes to opening a flight.

The [daylight approach to JFK](http://127.0.0.1:5183/?replay=DAL2702&t=170&pause=1&sun=day) provides a fixed reference. For these runs, the aircraft arrived at the first full follow-camera frame. Refinement ended at the first subsequent frame where Cesium reported that all tiles required for the current view had loaded. A useful city view arrives earlier. Each row is an individual Chrome session. Device resolution, network conditions, tileset changes and screenshot capture affect the numbers.

| Chrome window with 4K enabled | Arrival from open | Refined from open | Extra time after arrival | Google responses | Encoded Google transfers |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1540 × 906 before | 4.90 s | 9.70 s | 4.79 s | 1,363 | 100.9 MB |
| 1540 × 906 updated | 5.32 s | 7.38 s | 2.06 s | 1,554 | 109.0 MB |
| 3840 × 2160 updated | 5.22 s | 18.68 s | 13.46 s | 4,154 | 229.2 MB |

Both smaller-window runs used 3754 × 2209 drawing buffers. The updated handoff waited about 0.42 s longer for a continuous initial surface and used about 8 MB more data. The city looked clearer on arrival, and the post-arrival wait fell by 57%. In the updated smaller-window run both ion API requests and all 1,554 Google tile responses succeeded. Ion provided access and terrain heights. Most of the bytes came from Google's photorealistic city mesh and textures. A larger CSS viewport selects more tiles even with a similar drawing buffer. A Blue Ridge cruise sample took 1.19 s to finish refining after arrival and transferred 51 MB.

3DAir loads the selected aircraft and visible ground concurrently. The handoff checks six directions in the actual view and ignores sky. Turning toward the horizon early in the dive gives the city a head start. The renderer keeps each parent tile while the first group of children loads, then lets individual children refine. The final resolution and error targets stay unchanged. Cesium can raise screen-space error under memory pressure. See the [tileset controls](https://cesium.com/learn/cesiumjs/ref-doc/Cesium3DTileset.html) and [request scheduler](https://cesium.com/learn/cesiumjs/ref-doc/RequestScheduler.html). The implementation makes no independent offline tile store or speculative route downloads. [Google Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies) apply.

A moving [Philadelphia approach](http://127.0.0.1:5183/?replay=BAW6RB&t=373&sun=day) puts different demands on the renderer. In a 1540 × 906 window over about 56 seconds of flight, the height fell from about 350 m to 160 m above the terrain. The viewer received 390 MB across 11,917 Google responses with zero tile errors. The flight averaged about 27 frames per second after the camera arrived. The transfer rate averaged roughly 55 megabits per second. Bursts can be considerably faster.

On tall windows near the ground, the moving camera now gives new ground patches toward the sides of the frame higher priority. For a matched pair of 3840 × 2160 test runs we sampled the geometric error of the visible tile bounds along nine rays. From 11.4 to 24.5 seconds of the descent, the 90th percentile across the three foreground samples fell from about 31 to 15 CSS pixels. This is a geometric proxy for refinement and cannot measure image sharpness directly. Both flights averaged about 23 frames per second over that interval. Google transfers through 24.5 seconds went from 264 MB to 276 MB. The exact timing of any patch still varies.

A longer 3840 × 2160 run on the updated build transferred 518 MB of Google scenery across 16,657 responses during the first minute. The sampled frame rate after arrival averaged 22.9 fps. There were no HTTP or tile failures. The scene was still refining as the plane crossed the river. Some newly visible roofs and streets can remain soft for several frames. This is most evident close to the ground in a large window. No Runpod instance or data subscription is used.

Browser tests also covered interrupted entry, map return, re-entry, a delayed model, reduced motion and a simulated low flight over high terrain in Mexico City. The Mexico City test used an artificial aircraft position to exercise the height calculation. Its terrain and imagery streamed from the actual providers.

### Newark approach

The [UAL441 approach](http://127.0.0.1:5183/?replay=UAL441&t=348&bearing=0&elevation=8) provided the same low, nearly horizontal camera for paired runs. On entry, below 500 m above ground, the viewer temporarily asks for finer detail nearby while allowing coarser distant structures. The effect tapers between 3.2 and 4.9 seconds after the tilt starts. The original final detail targets and the aircraft drawing resolution stay in place.

Each column below counts completed tile loads with triangles by 2.9 seconds after tilt start. We counted tiles whose bounding sphere center was within 500 m of the camera at load time and whose sphere radius was below 2 km. The counts measure request priority. Tile sizes, scheduling and connections vary. They do not measure photographic resolution or a guaranteed speedup.

| Chrome run | Original | Near ground first |
| --- | ---: | ---: |
| Paused, 3780 × 2155 buffer | 15 | 95 |
| Paused, reverse test order | 24 | 60 |
| Moving, 3780 × 2155 buffer | 43 | 196 |
| Paused, 3840 × 2160 buffer | 14 | 106 |
| Paused, 3840 × 2160 repeat in reverse order | 12 | 98 |

UAL441’s [last airborne report](http://127.0.0.1:5183/?replay=UAL441&t=394.7&pause=1&bearing=0&elevation=9) was aligned with KEWR 22L. With a stale signal, 35 seconds of extrapolation at 119 kt moved the model 2.14 km beyond that report into a parking area. The new estimate stays at the report. The GPS height of −75 ft relative to the ellipsoid corresponds to about 34 ft above mean sea level with the local geoid correction. The details retain the original value. This does not establish a touchdown time.

At the old parking-area location, the cars remained distorted with zero pending or processing requests and the tileset reporting complete. [Google explains this limitation of photo-derived geometry](https://mapsplatform.google.com/resources/blog/commonly-asked-questions-about-our-recently-launched-photorealistic-3d-tiles/). The alternate imagery and OSM view was flatter and softer at this location. A more precise airport could use [regional clipping in Cesium](https://cesium.com/learn/cesiumjs-learn/cesiumjs-clipping-polygons/), a separately built airport model, [New Jersey aerial imagery](https://www.nj.gov/njgin/edata/imagery/) and [public elevation data](https://www.nj.gov/njgin/edata/elevation/). [Nearmap 3D](https://help.nearmap.com/kb/articles/85-3d-products) also supports Cesium 3D Tiles. No external airport model or new commercial data is installed.

## Aircraft mechanisms and audio

* Chrome desktop and a touch layout exercised day and night, navigation and landing lights, independent engine, flap and gear controls, reversals, holding the pose, four inspection cameras, flap settings, restoring a link and disabled controls on a glider. The fine controls remain open during light and sound changes.
* The Blender A220-100 clearance run checked tire intersections at 101 positions in each of two timing modes. It found none in the tested geometry. The PW1500G inlet fit checked neighboring blade clearance and the outer rim on four source geometries used by five exteriors. A 2.4-second 3840 × 2160 library sample at night with turning blades measured 60 animation frames per second on this Mac.
* The A220-300 and 767 tests exercised 13 paint variants across six airframe geometries and checked all hinges at 11 positions including reversal. Another 28 older exteriors acquired fan, rotor or propeller controls, with flap motion on 20 of those. Remaining fused assemblies are disabled. The checks verify modeled motion and fit. The underlying data cannot establish the exact motion on a particular aircraft.
* The five original effects, loop joins and rendered mixes were auditioned. Browser tests metered both Web Audio channels for the front view, close zoom and changes in bearing. Tests also checked pitch, pause, volume, mute, re-entry, changing aircraft, stopping, and suspending audio in the background. A separate Chrome tab switch verified suspension and resumption in both viewers.

## Rendering performance

The samples below use 3840 × 2160 buffers. Each is a short 2.1-second animation-frame measurement after the camera transition. The viewer was in the Google photorealistic scenery mode. The moving replay clock and the paused inspection clock have different workloads. Frame rates vary with weather, scene loading and the browser.

| View | Clock | Frames per second | Longest frame |
| --- | --- | ---: | ---: |
| Delta 988 over the Blue Ridge Mountains | Running | 35.4 | 33.4 ms |
| Delta 988 engine close-up | Paused | 28.8 | 50.1 ms |
| Delta 988 windshield close-up | Paused | 30.1 | 83.3 ms |
| Delta 1420 over Colorado | Running | 31.5 | 50.1 ms |
| British Airways 6RB over Philadelphia | Running | 30.3 | 50.1 ms |
| Delta 1226 near Atlanta | Running | 26.4 | 100.1 ms |
| United 1558 in cloud | Running | 22.8 | 116.7 ms |
| Delta 2702 at JFK, night override | Paused | 24.2 | 83.4 ms |

The live Long Island test measured 34.9 fps at 3689 × 2248. A 390 × 844 CSS-pixel mobile viewport rendered at 975 × 2110 using the Mac GPU. The 4K option targets 8,294,400 pixels with a 2.5× scale cap. Smaller windows and portrait screens use different buffer shapes and can have fewer pixels.

## Coverage and open issues

Across [ten regional samples](COVERAGE.md), 1,501 of 1,819 reports matched the designator, 97 used a family substitute and 220 had another labeled approximation. One TWR report remained map-only. The [gap list](model-gaps.csv) retains those distinctions and the unresolved paint groups. These counts come from running the matcher on dated observations. They do not measure actual selections or worldwide coverage. The detailed-model count overlaps the type count.

The controls were exercised on Chrome for macOS. Physical phones, Safari, Firefox and other GPUs remain untested. The image review covered representative angles and states. It did not independently verify each of the 933 entries against real-world photographs at every angle or zoom. The camera can expose coarse geometry, aliasing and historical markings, especially on the older models. Streaming scenery may take a few seconds to sharpen after a large view change. Some cloud layers show faint horizontal bands. The [source notes](SOURCES.md) describe uncertain altitude, weather, geographic coverage and motion.

## Repeat the checks

Run `node tools/ui-test.mjs --phone` against the local dev server to test phone selection, playback, rotation, recentering and the link to the matching 3D aircraft. It uses recorded fixes, checks that the tracker skips 3D downloads and saves screenshots in `.local/qa/test-phone`. A separate narrow touch viewport (`--narrow`) exercises tablet controls and requires the regional fixture used by the desktop suite. A small viewport alone should never select phone mode.

From the project directory with the local dev server running, run the following. Chrome map tests consume provider queries. The coverage command uses the recorded regional samples on this Mac.

```sh
FULL_TEXTURE_TEST=1 npm test
node tools/follow-bench.mjs
node tools/air-entry-qa.mjs
node tools/air-entry-qa.mjs --jetblue --edit
node tools/registrations.mjs
npm run build
node tools/preview-test.mjs
node tools/requests-qa.mjs
node tools/operator-qa.mjs
node tools/follow-qa.mjs
node tools/overview-qa.mjs
node tools/overview-touch.mjs
node tools/reuse-check.mjs hudson ny on 10 paused
node tools/reuse-check.mjs closed ny off 10 paused
node tools/reuse-check.mjs moving ny on 11 moving
node tools/reuse-check.mjs newark ewr on 9 moving 160
node tools/reuse-check.mjs approach ewr off 9 moving 160
node tools/reuse-check.mjs philly phl on 10 moving
node tools/renderer-check.mjs crj900-dal-rb --throughput
node tools/renderer-check.mjs b772-united --throughput
node tools/scene-check.mjs
node tools/turn-bench.mjs newark-on 'UAL441&t=348&bearing=0&elevation=8&sun=day' 1512x875 on
node tools/turn-bench.mjs newark-off 'UAL441&t=348&bearing=0&elevation=8&sun=day' 1512x875 off
node tools/turn-bench.mjs philadelphia-on 'BAW6RB&t=373&sun=day' 1512x875 on
node tools/turn-bench.mjs native-hudson 'RPA5753&t=132&sun=day' 3840x2160 on
node tools/airmode-qa.mjs --all
node tools/airmode-qa.mjs --neutral
bash tools/interactions.sh
node tools/studio-qa.mjs
node tools/gear-bay-qa.mjs bays
node tools/archive-qa.mjs archive
node tools/audio-qa.mjs
node tools/entrance-bench.mjs jfk 'DAL2702&t=170&pause=1&sun=day' on 1540x906
node tools/entrance-bench.mjs jfk-wide 'DAL2702&t=170&pause=1&sun=day' on 3840x2160
node tools/entrance-bench.mjs ewr-base 'UAL441&t=348&bearing=0&elevation=8&pause=1' on 3840x2160 baseline
node tools/entrance-bench.mjs ewr-near 'UAL441&t=348&bearing=0&elevation=8&pause=1' on 3840x2160 near
node tools/entrance-bench.mjs follow-wide 'BAW6RB&t=373&sun=day' on 3840x2160 descent
node tools/inspect.mjs
node tools/review-hd.mjs paint
node tools/review-hd.mjs base
node tools/lighting-test.mjs lighting
node tools/check.mjs daylight 'DAL988&t=180&sun=day' 4k
node tools/coverage.mjs --report .local/inspect/regions/*.json .local/inspect/ny.json .local/inspect/atl-normalized.json
```

The preview test uses IPv6 loopback on the allowed port and closes it at the end. Screenshots and logs stay under `.local/qa/`. With the Blender MCP window open, `bash tools/loft.sh --verify` rebuilds the reference profiles to a separate location and checks them against the existing exports. See the [build notes](BUILD.md) for the other model checks.
