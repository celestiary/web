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
  until `FRAME_BUDGET_MS` (4 ms) is spent.  A step returns true when its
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

`c.ui.transitions.last.report()` gives each task's state, its steps and when
it finished, from the change's start; `history` keeps the last eight.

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
  and `upload:` (its maps uploaded one a frame, done once
  `surfaceReady`; a map once: one the page redraws, the clouds' tiles as
  they land, is the page's to upload again).  The destination's places are fetched at begin when the
  arrival asks for them (`Places.LOAD_FRAC`).
- **The atmosphere** (`ThreeUi.atmosphereTables`): the destination's four
  tables (transmittance, in-scatter, multiple scattering, its in-scatter),
  one a frame, kept aside until the pass first draws that body and takes
  them, instead of building all four in that frame.
- **Overlays** (`overlayPreparer`): every overlay its setting has on, shown
  yet or not (`Scene.overlayNodesOn`), compiled and uploaded the same way.
  On the homepage the overlays are held hidden until a flight arrives, and
  the star names' sheet (3,360 names, 6086 px square) uploaded in their
  first frame.  After the first travel these tasks find nothing to do.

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
destination is a point and the frame is the starry sky, a map a frame.  A
single big map is still one upload: Mars's 8192×4096 terrain (about
400 ms on SwiftShader) and the star names' sheet (330–370 ms) are each one
slow frame early in the flight.  On a real GPU both are far quicker, and
the JPEGs are decoded off the main thread first (`decoded`: an image's
`decode()`), which was most of their upload there.

## Not yet

- **Cesium's layers.**  A body with a Cesium layer (Earth; the Moon and
  Mars with ion) wakes it as the camera comes near: its IAU table, its
  workers, the first tiles, GIBS's night lights, and its composite's five
  programs, compiled in one frame as Earth reaches 6 px (124 ms on
  SwiftShader, now the flight's slowest frame near Earth).  A preparer
  could wake it on the way: the next step.
- **The star names' sheet** is 6086 px square for 3,360 names, each in a
  square cell as wide as its name (a point sprite); a packing of its own
  would make it a fraction of that.
- **The satellites** (the Moon's flight passes Earth with the orbits on)
  load and build their sheets on arriving.
- **Settle tasks**: nothing uses the settle phase yet; the arrival's own
  work (the places' label sheets, built and uploaded on the LOD hook's
  frame) is what it's for.
