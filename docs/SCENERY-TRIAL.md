# Building geometry in WebAssembly

This branch carries the [issue 25](https://github.com/Tokens4Humanity/3DAir/issues/25) measurement code and the optional Rust trial.
The [decision criteria](SCENERY-EXPERIMENT.md#decision-before-the-rust-trial) predate the runs.
Both builds use the same six visible building slots and request exact archive ranges with `cache: 'no-store'`.
The website still uses WebGL 2.
Normal installation, tests and builds do not need a Rust compiler.

## Run the comparison

Use a clean checkout of this branch.
Run `npm ci` and install a GPU-enabled Chromium browser with `npx playwright install chromium`, or set `BROWSER` to its executable.
The optional trial needs rustup with Rust 1.100.1 and the `wasm32-unknown-unknown` target.
If you already have rustup, the following installs the pinned version without selecting it as the default.

```sh
rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown --no-self-update
```

The full command compares JavaScript and Rust on Manhattan, Newark and Colorado.
It uses 1080p and 4K, first with the 1× globe and then with it closed.
It runs three pairs per configuration.
The second pair starts with Rust.
Each run starts a new browser, loads the replay, turns 180°, returns, pauses for four seconds and plays for eight.
Run on mains power and allow time and bandwidth for 72 sessions with live open sources.

```sh
node tools/scenery-trial.mjs --matrix
```

For the smaller Manhattan trial, run

```sh
node tools/scenery-trial.mjs manhattan 1080p cold --entry
```

- `node tools/scenery-trial.mjs --check` compiles the module and compares the generated buffers on synthetic input without opening a browser.
- `node tools/scenery-trial.mjs manhattan 1080p geometry --verify-mesh` checks the live building cells against the JavaScript reference in the same worker.
  Exclude this double computation from performance results.
- `node tools/scenery-trial.mjs newark 4k sample --pairs=1 --hidden` runs one pair with the globe closed.
- Choose a fresh label each time.
  If you interrupt a long run, use the same command with `--resume` from the same commit.
  Keep incomplete attempts separate.
  Read the output in `.local/qa/scenery/` or set `RUNS` to a separate directory.
  Inspect the pictures, frame intervals, load, errors, missing response sizes and tile counters before comparing times.
  See [how to read the trace](SCENERY-EXPERIMENT.md#how-to-read-the-trace).

## What crosses the boundary

The [worker](../src/earth/earth-worker.js) retrieves the same footprint ranges, elevations and images in both cases.
[JavaScript](../src/earth/buildings.js) still reads the vector data, chooses parts and materials, fits roofs, samples the foundation and triangulates the plan.
[The adapter](../src/earth/wasm-building.js) packs one cell at a time into a reusable array of doubles.
[Rust](../tools/building-mesh.rs) projects the vertices, builds the walls and roof faces, writes the indices and packs the vertex attributes.
The worker copies the finished arrays out of Wasm memory and transfers them as usual.
No external crates or generated bindings are required.
The command builds in `.local/` and prints the binary digest.

The startup clock includes the module fetch, compilation and instantiation.
The module comes from the loopback server, so a remote transfer could cost more.
The worker stage includes packing, the Rust call and all output copies.
The comparison also adds the full module setup time to that stage once, even when setup overlaps other work.
It does not add setup again to elapsed startup time.

The reference check requires identical counts, roof flags, colours, UVs, wall attributes and indices.
Positions may differ by at most 0.25 mm per coordinate after conversion to 32-bit floats.
The check records counts and the largest accepted difference.
Source data stays in the worker.

The `mesh` fields `copyIn`, `kernel` and `copyOut` time the final input copy, Rust mesh construction and output copy in milliseconds.
They sit inside the worker stage.
The stage also includes preparing and packing the plans.
The memory estimate `capacity` covers the Wasm linear memory and the JavaScript input array.
