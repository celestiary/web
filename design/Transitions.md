# Transitions: scene changes with a lifecycle

A travel from one place to another (a flight from the homepage, the app's
go to a body) used to leave each part of the scene to notice the camera
coming near and do its own work then: a body built its near surface when
its disc grew, compiled its shaders on the frame that first drew it, and
uploaded every map in that frame too; the overlays held on the homepage
uploaded their label sheets on the frame they came in.  Each piece was
reasonable alone, and together they stuttered: one frame of several
hundred milliseconds as each body first showed, and another on arriving.

`js/scene/transition/` gives such a change an explicit lifecycle instead.
The change is planned when the travel starts, from where it arrives; the
parts of the scene with work for it add *tasks* to it then; the scheduler
runs the tasks a little each frame while the camera is still on its way;
and what the arrival needs is ready when it gets there.

## The lifecycle

`TransitionScheduler` (on `ThreeUi`, `c.ui.transitions`) runs one change
at a time, a `Transition`:

- **begin** (`begin(name, plan)`): `ThreeUi.approach` begins one for every
  travel to a body (Celestiary's flights and `Scene.goTo`), named
  `travel:<body>`, its plan the body, where the camera arrives and where it
  starts.  Each *preparer* registered with the scheduler adds its tasks;
  each task's `start` runs at once, so fetches overlap the travel.
- **prepare**: each frame (`tick`, in the render loop before the render,
  under the perf overlay's `transition` row) the prepare tasks step, in
  priority order, within the frame's budget: at most one GPU step
  (`GPU_STEPS_PER_FRAME`: a compile started, one map uploaded) and CPU steps
  until `FRAME_BUDGET_MS` (4 ms) is spent.  A GPU step's real cost lands
  in the render after it (an upload's copy and mipmaps, a compile's link),
  so the scheduler times each frame from tick to tick: a frame slower than
  `SLOW_FRAME_MS` (25 ms) and `SLOW_FACTOR` (1.5) of the machine's usual
  frame (`frameMs`, a running mean of the frames after no GPU step) after
  one that ran a GPU step rests the GPU steps for as many usual frames as
  it took (at most `MAX_REST`), spreading the work out instead of one slow
  frame after another.  Judged against 16.7 ms, every one of SwiftShader's
  250 ms frames was slow, the GPU rested after each step, and Earth's maps
  weren't up when it was first drawn.  A step returns true when its
  task is done, false to be called again, or `'idle'` when it's waiting on
  something (a fetch), which doesn't use the frame's GPU step.
- **arrive** (`arrive()`, from `settleArrival` and the approach's end): what
  isn't prepared is left to the frame that draws it, as before, and marked
  `late` in the report.
- **settle**: the settle tasks step the same way, for work that belongs
  after arriving; then the change is `done`.
- **cancel**: another travel's begin cancels the change in progress, and so
  does an approach interrupted (the user takes the camera).  What its tasks
  did stays done: a compiled program, an uploaded map.  An arrival that
  re-aims at its own body (Celestiary's `_restoreView` after a flight, a
  `goTo` to the same body) doesn't restart a change that's settling.

`c.ui.transitions.last.report()` gives each task's state, its steps, their
time (`ms`, `maxMs`, the CPU's) and when it finished, from the change's
start, and `slow`: each slow frame while it ran (`atMs`, its length `ms`)
with the steps that ran just before it.  `history` keeps the last eight,
and the perf overlay's snapshot (`?perf=1`, Copy JSON) carries them as
`scene.transitions`: on a real GPU, the way to see what a flight still
costs.

## The preparers

`bodyWarmup.js`:

- **Bodies** (`bodyPreparer`): the destination, the planet it goes round,
  any other body the arrival's view shows as a disc (`SUBJECT_MIN_PX`), and
  any that size in view on the way (`arrivalSubjects`; the way is taken as
  straight, looking at the destination, sampled more closely near it): the
  Moon passed on the flight in to Earth, Earth beside the Moon.  Each gets
  `near:` (Planet `preloadNear`: its near surface built and its maps
  fetched), `compile:` (its programs compiled for the scene buffer, two
  rounds, the second for what was built meanwhile such as the cloud shell)
  and `upload:` (its maps uploaded a step a frame, below, done once
  `surfaceReady`; a map once: one the page redraws, the clouds' tiles as
  they land, is the page's to upload again).  The destination's places are fetched at begin when the
  arrival asks for them (`Places.LOAD_FRAC`).
- **The atmosphere** (`ThreeUi.atmosphereTables`): first its programs,
  compiled off the main thread: the tables' six (stand-ins with the same
  shaders and defines, `precomputeStandIns`, kept until the tables are
  built, so each table's own material finds its program in three's cache)
  and the pass's for the body (`_compileAtmPass`: its `MIE_PEAK`, `CLOUDS`
  where it has clouds, `NIGHT_SKY` either way, for the canvas and the
  meter; the pass's material keeps each program it has built).  Each was
  compiled in the frame that first drew it: on Metal a link the GPU
  process waits for.  Then the destination's four tables (transmittance,
  in-scatter, multiple scattering, its in-scatter), one a frame, kept
  aside until the pass first draws that body and takes them, instead of
  building all four in that frame.
- **The destination's Cesium layer** (`CesiumLayers.warmTargets`): the
  passes that bring its frames into the scene buffer (the decode, the night
  lights, the shell's stencil, the ground's depth), compiled in their own
  scenes; they were compiled on the frame the layer first drew (five
  programs as Earth reached 6 px, now two).
- **Overlays** (`overlayPreparer`): every overlay its setting has on, shown
  yet or not (`Scene.overlayNodesOn`), compiled and uploaded the same way.
  On the homepage the overlays are held hidden until a flight arrives, and
  the star names' sheet (3,360 names, 6086 px square) uploaded in their
  first frame.  After the first travel these tasks find nothing to do.

### A map's upload

A map goes up from an ImageBitmap (`bitmapReady`, `uploadMap`):

- **Decoded off the main thread, from its bytes.**  The element's own
  upload converts it in the call (flips, unpremultiplies, decodes what
  isn't), and `createImageBitmap` of the element does the same,
  synchronously, on the main thread (47 to 73 ms for a 4096 × 2048 map on
  SwiftShader's machine; on the M2 the 64 to 93 ms upload steps).  So the
  image's URL is fetched again (the HTTP cache answers, no bytes over the
  wire) and `createImageBitmap(blob)` decodes it on the browser's own
  thread, flipped as the texture wants (`decodeOffThread`; the element's
  bitmap where the bytes can't be had).
- **Big maps in strips** (over `STRIP_PIXELS`, half a megapixel, plain
  8-bit RGBA): one `texSubImage2D` of a 4096 × 2048 map still took 60 ms
  on SwiftShader and up to 93 on the M2, so it goes up in strips of 128
  rows, as many a step as `STRIP_BUDGET_MS` (3 ms) allows after the first,
  into a staging texture three doesn't draw; then a step allocates the
  map's own storage and copies the staging in on the GPU
  (`copyTextureToTexture`, which makes the mipmaps).  No frame draws a map
  half there: if the page draws it meanwhile, three uploads it then, and
  the staging is dropped.  The GPU holds the same pixels as three's own
  upload, every texel at every level (checked by reading both back, sRGB
  and linear).
- **Canvases** (the star names' sheet, 6086 px square) go up in strips
  too, each snapshotted from the canvas (`createImageBitmap(canvas, rect)`)
  a step before it's uploaded; a canvas redrawn meanwhile is left to three
  to upload as it is then.  Bit for bit the same as three's upload, with
  premultiplied alpha and without.

### Off the travel's frames

Work that isn't a preparer's, but ran in the frames of a first flight:

- **The clouds' noise** (`CloudVolume`, built with Earth's near surface):
  its three textures were built on the main thread a slice at a time,
  6 ms of every frame for about a second of CPU, through the flight; now
  in a worker (`noiseWorker.js`, `docs/clouds/noise-worker.js`;
  `?cloudWorker=0` builds them here, as before).  The scene's animation
  during Earth's flight went from 22-31 ms a frame to about 8 on
  SwiftShader's machine; on the M2 its `update` row was 18 ms a frame.
- **The near surfaces' spheres** (`sphereGeometry`): three's
  `SphereGeometry` built each 512 × 256 surface from scratch, 35 to 40 ms,
  Earth's and the Moon's in the flight's second frame.  A unit sphere is
  built once in typed arrays (the same vertices, uvs and index) and each
  body gets its positions scaled, the rest shared: 2 ms after the first.

### What three.js gives for it

- `renderer.compileAsync(node, camera, scene)` builds the programs of every
  material under a node, drawn or not, with the scene's lights, without
  drawing; with `KHR_parallel_shader_compile` it resolves when they're
  linked.  The program's cache key includes the render target's colour
  space and tone mapping, so it compiles with `_sceneRT` bound, where the
  bodies draw: compiled for the canvas, the first draw built another.
- Once compiled, `renderer.properties.get(material).uniforms` lists every
  texture the program samples, those an `onBeforeCompile` added (Earth's
  night lights, months and sea ice) included.
- `renderer.initTexture(texture)` uploads one; `properties.get(texture)
  .__version !== texture.version` says it isn't up yet.

## Measured

SwiftShader, 800×500, a local build without ion, the homepage's flight to
each body from the Sun (its progress capped at 25 ms a frame so
SwiftShader's slow frames don't skip it).  The median frame on the way is
7 to 12 ms there.  On Earth's 52 s flight every task is done 10 s in.

| | Before | After |
|---|---|---|
| Mars's first disc frame | 721 ms (two programs, three maps: the 4096 colour and 8192 terrain maps 115 and 411 ms) | 23 ms |
| Earth's first disc frame | 405–520 ms (three programs, eight maps) | 36 ms |
| the Moon's first disc frame | 430 ms (on its own flight, and again passed on Earth's) | 45 ms; passed on Earth's, prepared at 14 s and never a slow frame |
| the arrival at Mars or the Moon | 360–370 ms (the star names' sheet, 6086 px square, as the overlays came in) | 47 ms at Mars |
| the atmosphere's first frame, at 1.1–1.5 px | 100–270 ms (its four tables) | gone: the tables built on the way |

The work isn't gone: it's moved to the start of the travel, where the
destination is a point and the frame is the starry sky, a step a frame.
Since the strips, the decode off the thread and the compiles ahead (the
same flights):

| | Before | After |
|---|---|---|
| Earth's slowest upload step | 104 ms (a 4096 map in one call, from a bitmap made on the main thread) | 18 ms |
| Earth's upload steps, all told | 282 ms | 102 ms |
| the star names' sheet | 366–385 ms in one step | 72 ms, its GPU copy and mipmaps, which SwiftShader does on the CPU |
| the atmosphere pass's first draws | a 200 ms frame (its program, with the Milky Way's) | the pass compiled on the way; 52 ms left, the Milky Way's |
| the scene's animation on Earth's flight | 22–31 ms a frame (the clouds' noise) | about 8 |

### On an M2

The perf snapshot's `scene.transitions` from a homepage flight to Earth
(1470×838 at 2×, ANGLE Metal), after the pacing and Cesium's passes: the
flight was 4.6 s and every task done by 2.6 s; the slow frames left were
the maps' uploads, timed in the step itself, on the main thread: Earth's
4096 × 2048 maps 127, 81 and 123 ms, the night lights 12, the Moon's 71
(the frames 157, 110, 159 and 103 ms), and frames of 28 to 43 ms after
the other steps, compiles and the atmosphere's tables (5 to 10 ms each
in the step).  An image element's upload converts it in the call (flips,
unpremultiplies, decodes what isn't), so the upload now takes an
ImageBitmap of it made off the thread with the flip done
(`bitmapReady`, `uploadMap`), and puts the element back after.

The next snapshot, with those bitmaps, still had Earth's upload steps at
47 to 93 ms: `createImageBitmap` of an element is made on the main thread,
in the call.  And the scene's `update` was 18 ms a frame, the clouds'
noise among it; a 185 ms first frame (the near surfaces' spheres, the
atmosphere's first table and its compile) and frames of 104 to 125 ms
near the end with no step before them (the atmosphere pass's programs,
compiled as it first drew Earth, and Cesium's layer coming in).  Hence
the decode from the bytes, the strips, the compiles ahead, the noise's
worker and the spheres (above).

## Not yet

- **Cesium's layers' wake.**  A body with a Cesium layer (Earth; the Moon
  and Mars with ion) wakes it as the camera comes near: its first tiles,
  GIBS's night lights, and two programs still compiled as Earth reaches
  6 px (the surface's variant, `uDiscInflate`).  Its passes' programs are
  compiled on the way now.  Its imagery's first textures (two 4096 × 2048
  `texImage2D`s, 108 ms on SwiftShader with `?cesium=page`) land as the
  layer comes in, at 2 to 6 px; on the guest page they're the guest's,
  and the frame held for its view waits for them.  Waking the guest on
  the way, its frames drawn and not shown, would move them.
- **The first draw of a body's near surface** compiles its program: the
  surface is built (`preloadNear`, in the frame's animation) and drawn,
  a sub-pixel disc, in the same frame, before `compile:` can run.
- **The Milky Way's and the galaxies' passes** compile as they first draw
  on the way (a 52 ms frame on SwiftShader).
- **SwiftShader hides the GPU's share.**  Its frames time the CPU's issue;
  the copy and mipmaps of an upload, and the atmosphere's tables (3.4 s for
  one of them), land in the next frame, which the tick-to-tick `slow` list
  sees and a timer round `renderLoop` doesn't.  The table above is the
  latter; the real GPU's numbers are the `slow` list in a snapshot.
- **The star names' sheet** is 6086 px square for 3,360 names, each in a
  square cell as wide as its name (a point sprite); a packing of its own
  would make it a fraction of that, and its strips fewer.
- **The satellites** (the Moon's flight passes Earth with the orbits on)
  load and build their sheets on arriving.
- **Settle tasks**: nothing uses the settle phase yet; the arrival's own
  work (the places' label sheets, built and uploaded on the LOD hook's
  frame) is what it's for.
