# AGENTS.md

Working norms for AI agents (Claude Code, Codex, etc.) contributing to
celestiary. `CLAUDE.md` is a symlink to this file. Read it before
starting work, and keep it current when you learn something the next
session would otherwise rediscover.

Always read these three, and [ROADMAP.md](ROADMAP.md) before picking up
new work:

- [DESIGN.md](DESIGN.md): architecture and design overview.
- [STYLE.md](STYLE.md): code style (ESLint enforces most of it).
- [PLAYBOOK.md](PLAYBOOK.md): how we plan, debug, test and collaborate.

## Where to look

Read the doc for the area you're touching before reading code. The docs
record why things are the way they are, including approaches that were
tried and dropped.

| Working on | Read first |
|---|---|
| What's planned, in what order, and cross-track decisions (data policy) | [ROADMAP.md](ROADMAP.md): [now / next / later](ROADMAP.md#now--next--later), [tracks](ROADMAP.md#tracks), [the galaxy plan](ROADMAP.md#the-galaxy-plan); epics are issues labelled [`epic`](https://github.com/celestiary/web/issues?q=is%3Aopen+label%3Aepic) |
| Class hierarchy, scene graph, animation loop | DESIGN.md: [core classes](DESIGN.md#core-class-hierarchy), [scene graph](DESIGN.md#scene-graph-structure-per-planet), [animation loop](DESIGN.md#animation-loop) |
| Scene changes with a lifecycle: a travel's destination prepared on the way (near surfaces, shaders compiled, maps uploaded), the scheduler's phases and budget, adding a preparer | [design/Transitions.md](design/Transitions.md) |
| Units, frames, coordinates | DESIGN.md [coordinate system & scale](DESIGN.md#coordinate-system--scale); [js/permalink.md](js/permalink.md#coordinate-system) |
| Camera, navigation, targeting (`goTo`, `setTarget`, keys) | DESIGN.md: [camera controls](DESIGN.md#camera-controls), [follow](DESIGN.md#follow), [navigation](DESIGN.md#navigation-goto-flow), [setTarget and lookAtTarget](DESIGN.md#settarget-lookattarget-c-key); the camera control, proposed: [design/UI.md](design/UI.md#the-camera-control-proposed) |
| Rendering, overlays and the `v` visibility groups | DESIGN.md: [rendering techniques](DESIGN.md#rendering-techniques), [overlays & visibility groups](DESIGN.md#overlays--visibility-groups) |
| Cesium layers: Earth, Moon, Mars in place | [CESIUM.md](CESIUM.md): [architecture](CESIUM.md#architecture), [camera, light and ground](CESIUM.md#camera-and-light-coupling), [data](CESIUM.md#data), [atmospheres](CESIUM.md#atmospheres), [tiles and lighting](CESIUM.md#tiles-and-lighting-ion-3d-tiles), [parity check](CESIUM.md#parity-check), [follow-ups](CESIUM.md#follow-ups) |
| Changing Cesium itself: the fork (celestiary/cesium), the patches in `patches/`, upstreaming | [CESIUM.md, patching Cesium](CESIUM.md#patching-cesium) |
| Cesium on a page of its own, on the fork's Pages, as a cross-origin NetGL guest (the default since 2026-12-01; `?cesium=page` for the same page, the fallback): what crosses, lag, hosting | [design/CesiumGuest.md](design/CesiumGuest.md) |
| The Cesium guest page as another app's guest (Share's): its host API, the URL, messages, frame-ends, colour, depth, versions (`v<N>/`), types (`js/cesium-guest/protocol.d.ts`) and the standalone three.js host (`examples/cesium-guest-host/`, `yarn cesium-guest-example`) | [design/CesiumGuestAPI.md](design/CesiumGuestAPI.md) |
| New York as a peer guest beside Cesium, by Cesium's exact depth sampled in celestiary's context (proposed, #392; prototyped) | [design/NewYorkPeer.md](design/NewYorkPeer.md) |
| Slop New York at Manhattan in Earth's Cesium layer (the layers control's *New York (3D city)*, `layers:nyc`, `?nyc=1`): the nested NetGL chain, Cesium's external renderers, the city's colour contract | [CESIUM.md, New York](CESIUM.md#new-york) |
| The Sun's activity by date, spots, flares, prominences, corona, CMEs, eclipses, glare, solar wind | [js/scene/Sun.md](js/scene/Sun.md); the photosphere and every star: [js/scene/Stars.md](js/scene/Stars.md) |
| The activity view (`?sun=euv`: an EUV imager's disc in a coronagraph's field, where flares, erupting prominences, streamers and CMEs show), and a star's activity against the Sun's by class, rotation and age | [js/scene/Sun.md](js/scene/Sun.md): [the activity view](js/scene/Sun.md#the-activity-view), [erupting prominences](js/scene/Sun.md#erupting-prominences), [other stars](js/scene/Sun.md#other-stars) |
| Planet materials, lighting and exposure, texture sources and their recipes | [js/scene/Planet.md](js/scene/Planet.md): [lighting and exposure](js/scene/Planet.md#lighting-and-exposure), [surface texture sources](js/scene/Planet.md#surface-texture-sources) |
| The HDR pipeline: the scene buffer, units, the one tone map, display-referred materials | [js/scene/HDR.md](js/scene/HDR.md); DESIGN.md [HDR pipeline](DESIGN.md#hdr-pipeline) |
| The atmosphere pass | [js/scene/atmos/composition.md](js/scene/atmos/composition.md) (what it does and its knobs); [BRUNETON.md](js/scene/atmos/BRUNETON.md) (the LUT design) |
| Earth's clouds: the far-field shell from the day's map, and the volumetric clouds up close | [js/scene/Planet.md, clouds](js/scene/Planet.md#clouds) (the map and the shell); [js/scene/atmos/clouds.md](js/scene/atmos/clouds.md) (the volumetric model, its sources, the seeding, the hand-off, cost, other bodies) |
| Permalinks (`#path@lat,lng,alt;t=…;cq=…;fov=…`) | [design/URLs.md](design/URLs.md) (the whole URL, and the state tokens for the drawer and its apps); [js/permalink.md](js/permalink.md) (the view's encoding) |
| The changelog: `CHANGELOG.md`, its entry format, `changelog.json`, drafting from merged PRs | [tools/changelog/README.md](tools/changelog/README.md); [What's new epic #244](https://github.com/celestiary/web/issues/244) |
| What's new on the homepage, the changelog tour, the `#;news:tour` link | DESIGN.md [what's new](DESIGN.md#whats-new-and-the-changelog-tour); [design/URLs.md](design/URLs.md#news-token); [tools/changelog/README.md](tools/changelog/README.md) (the entries) |
| Social post drafts from the changelog (`yarn posts`), the first campaign, what to attach and how to publish | [tools/posts/README.md](tools/posts/README.md); [What's new epic #244](https://github.com/celestiary/web/issues/244) |
| The interface's look: the design system, its tokens, the info panel's tiers, the phone sheet, and the redesign's phases | [design/UI.md](design/UI.md); DESIGN.md [the info panel](DESIGN.md#the-info-panel) |
| Colours: every designed colour, chrome and scene, in `js/theme.js` (the chrome's set as CSS custom properties at load, `applyCssColors`) | [design/UI.md, the theme](design/UI.md#the-theme) |
| Search | [js/search/DESIGN.md](js/search/DESIGN.md) |
| Lagrange points, Hill spheres, synchronous orbits (every pair), orbital regimes (LEO, MEO, GPS, Molniya, sun-synchronous, cislunar space), three-body orbits (halo, Lyapunov, DRO, NRHO; the CR3BP), and the rest of #272's orbital structure | [js/scene/Lagrange.md](js/scene/Lagrange.md); DESIGN.md [orbital elements](DESIGN.md#orbital-elements) |
| A craft's integrator (#11): the force model on the ephemerides, the integrators and their energy drift, Lambert, the transfer to the Moon, the `craft:` flights | [js/scene/Craft.md](js/scene/Craft.md) |
| Places (surface points of interest) | [js/scene/places.md](js/scene/places.md) |
| Earth satellites: CelesTrak's GP data, SGP4, the TEME frame, old elements, targeting and riding one | [js/scene/satellites/Satellites.md](js/scene/satellites/Satellites.md) |
| The space networks: Starlink's whole constellation, Iridium and its crosslinks, the Deep Space Network and DSN Now's live links; the compact elements, the propagation in slices | [js/scene/networks/Networks.md](js/scene/networks/Networks.md) |
| The sky guest: celestiary itself, less its chrome, drawing another app's camera from a place on Earth (`sky.html`; exo.cafe's abode): the boot on a handed-in renderer, the view in the equator of date, the meter in a guest, the check host (`yarn sky-host`) | [design/SkyGuest.md](design/SkyGuest.md) |
| Layer mode: celestiary's orbits (satellites, the networks) as a NetGL guest page (`layer.html`) in another app's globe; its contract (view, time, anchors, origins) and the two-origin check host (`yarn layer-host`) | [design/LayerMode.md](design/LayerMode.md) |
| Populations round a body (satellites, orbiters, the Deep Space Network's): groups, the names budget, the panel's section, the `pop:` token, adding one | [js/scene/population/Population.md](js/scene/population/Population.md) |
| 3D models (glTF, `loadModel`), spacecraft at their JPL Horizons positions (Webb), their sources and licences | [js/scene/models.md](js/scene/models.md) |
| Rings | [js/scene/rings/rings.md](js/scene/rings/rings.md) |
| Gaia's stars and the point-population engine (tiles, budget, epoch, photometry, merge, rebuilding) | [js/scene/Gaia.md](js/scene/Gaia.md) |
| The Milky Way: its structural model, its light in exposure units, the march, the meter's galaxy anchor | [js/scene/MilkyWay.md](js/scene/MilkyWay.md) |
| Star discs and colours: temperature from class, blackbody colour, limb darkening, granulation, spots | [js/scene/Stars.md](js/scene/Stars.md) |
| The widgets drawer and dock (apps, pin, stop) | DESIGN.md [widgets drawer and dock](DESIGN.md#widgets-drawer-and-dock) |
| Human expansion (an app: BFS spread across the stars) | [js/scene/Colonization.md](js/scene/Colonization.md) |
| The Rubin Observatory on Cerro Pachón following 2026 ED138, its first dwarf planet candidate (an app: the model, its pointing, the object's apparent path, the body's JPL elements; Rubin's image on the sky, its WCS and tiles) | [js/scene/rubin/Rubin.md](js/scene/rubin/Rubin.md); the image: [the imagery](js/scene/rubin/Rubin.md#the-imagery) |
| Sky imagery as HiPS surveys (HEALPix tiles on the sky): the layer, a survey's manifest and coverage (MOC), the tile's orientation in its cell, Rubin's First Look, ESASky's JWST, adding Hubble's | [js/scene/sky/Sky.md](js/scene/sky/Sky.md) |
| Earth's cryosphere (#380): the day's sea ice from GIBS on both globes and the bundled atlas Earth breathing draws (built: the `W` key, `seaice/`, `tools/seaice/atlas.mjs`), then the thickness model, floes and icebergs up close, the ice sheets' thickness (proposed) | [js/scene/Planet.md, sea ice](js/scene/Planet.md#sea-ice) (what's built); [design/Cryosphere.md](design/Cryosphere.md) (the plan) |
| Earth breathing (an app: the clock's day steps at solar noon over the seasons, `time:step=`; the time panel's toggle; `solarNoon.js`) | [design/URLs.md, Earth breathing](design/URLs.md#earth-breathing-breathing), [the time token](design/URLs.md#time-token) |
| Suntan (an app: a concept mission to the Sun's surface on Parker Solar Probe's path): the mission model and how it's checked against Parker, its sensors (sunlight, temperatures by layer, wind, field), the panel; the research, trajectory numbers and STEP model in `design/suntan/` | [js/scene/suntan/Suntan.md](js/scene/suntan/Suntan.md) |
| Other galaxies: SPARC's 175 discs from their parameters, their data and cross-match, levels of detail, rotation curves | [js/scene/Galaxies.md](js/scene/Galaxies.md); the model they share with the Milky Way, [js/scene/MilkyWay.md](js/scene/MilkyWay.md) |
| Social previews via the portal proxy | [portal/DESIGN.md](portal/DESIGN.md) |
| Where code lives | DESIGN.md [key files](DESIGN.md#key-files-reference) |
| Adding bundled data (Git LFS, `dataUrl`), what a PR preview copies | DESIGN.md [data policy](DESIGN.md#data-policy) |
| The compositing library under the Cesium layers (portal-netgl) | [portal AGENTS.md](https://github.com/pablo-mayrgundter/portal/blob/main/AGENTS.md), its [DESIGN.md](https://github.com/pablo-mayrgundter/portal/blob/main/packages/portal-netgl/DESIGN.md) and the [portal-layers design](https://github.com/pablo-mayrgundter/portal/blob/main/docs/portal-layers.md) |

## Working efficiently

- **Toolchain: yarn and bun, Node 22.**
  - `yarn lint` runs ESLint.
  - `yarn precommit` runs lint, all tests and the bundle check, at once
    (`tools/test/precommit.mjs`: about 50 s on 4 cores, the tests' time).
    The git pre-commit hook runs it too, so a commit that fails it
    doesn't happen.
  - Frequent lint catches: `no-mixed-operators` (parenthesise
    `a / b + c`) and unused `catch (err)` (write `catch {`).
- **`yarn test` runs the tests in parallel**, each file in a `bun test`
  process of its own, one worker per core (`tools/test/run.mjs`; about
  40 s on 4 cores, against 135 s for one process).
  - Files start longest first, by `tools/test/timings.json`, and a worker
    takes the next when it's done; a file the timings lack is taken as
    their median. A passing file prints nothing; a failing one prints
    its whole output when it ends, and the run ends with the combined
    counts and the list of failed files. Exit status is non-zero if any
    failed.
  - One file: `bun test path/to/file.test.js` as ever, or
    `yarn test js/Keys` (any file whose path contains it, as bun does;
    other flags go to bun: `yarn test js/Keys -t name`).
  - One process, as before: `yarn test:serial` (or `TEST_SERIAL=1 yarn
    test`, or plain `bun test`).  Use it when a failure may come from
    files sharing a process, and to see what `mock.module` leaks (below).
  - One shard: `yarn test --shard=2/3` runs the second of three balanced
    shards (CI runs `--shard=i/2`), `--list` prints what would run with
    the estimates, `--jobs=N` or `TEST_JOBS=N` sets the workers.
  - **Refresh the timings** with `yarn test:timings` when files have been
    added or become much slower or faster (it runs them all, so the
    machine should be quiet), and commit `timings.json`.  Stale entries
    are harmless; only the balance of the shards suffers.
  - **CI** runs `lint` (lint and the bundle check), `test (1/2)` and
    `test (2/2)` side by side, and a `precommit` job that passes when
    those do: the name branch protection may ask for.  A new shard count
    is the matrix and the `/2` in `.github/workflows/ci.yml`.
  - The run allows each test 15 s (`--timeout=15000`), not bun's 5 s:
    beside other workers a 2-3 s test takes twice that.  A test that
    takes over about 4 s alone still gets its own timeout in the test
    (`it(name, fn, 30000)`), so plain `bun test` passes it too.
- **`yarn build` replaces `docs/` wholesale** (`docs/` is build output:
  never edit it). A static server started inside `docs/` then serves
  nothing, so restart it after each build, e.g.
  `(cd docs && python3 -m http.server 5400 &)`.
- **`python3 -m http.server` answers a missing path with its own 404**,
  not the site's `404.html` as GitHub Pages does, so deep routes and
  the `/web/` redirect stub can't be tried with it. `yarn serve`'s proxy
  serves `public/404.html` for its misses; for a build, use a server that
  answers misses with the top-level `404.html` of the site they fall
  under. `esbuild/notFound.test.js` runs the page's script directly.
- **Tests run in bun with no real DOM**, and `Celestiary.test.js`
  replaces ThreeUI with a stub (`StubThreeUI`):
  - When Celestiary starts using a new ThreeUI member, add it to the
    stub.
  - The homepage tour, and anything that starts at "now", runs at the
    real clock. A test that depends on where the tour or the bodies are
    pins it with `setSystemTime` (bun:test) and resets it after, or it
    passes at some hours and fails at others.
  - A test that counts what a load fetches awaits the load's promise
    (`scene._satellitesPending`, `scene._networksPending[key]`), not a
    fixed sleep: those loads are a dynamic import first, and under a busy
    machine the import outlasted a 20 ms wait and its fetch was counted in
    the next test (`Celestiary.test.js`, "what a load fetches").
  - Keep DOM work (image loads, element creation) out of synchronous
    paths that tests drive, such as `Scene.setTarget`. Defer it to the
    animation loop: `preAnimCb` on a scene node runs every frame.
- **`mock.module` is process-global in bun**: `Celestiary.test.js` mocks
  `./scene/SpriteSheet`, so in one `bun test` process (all files together:
  `yarn test:serial`) a test that needs the real class gets the stub.
  `yarn test` gives each file its own process, so nothing leaks there and
  no file's result depends on the others or on their order (none did, when
  it was checked: all 211 files pass alone).  The code below is still
  written to pass in both, for the people who run `bun test`:
  - Import the real class by a name the mock doesn't take
    (`SpriteSheet.test.js` imports `'./SpriteSheet.js?real'` through a
    variable, which lint lets through), and in tests of code that builds
    sheets (Places) assert on `userData` (`labelTargets`, `labelRank`),
    not on the sheet's fields.
  - The `./vsop` mock (Earth fixed at 1 AU on +X) doesn't reach a module
    that loaded the real VSOP87C first: in some file orders (`bun test
    --randomize --seed 1`) Celestiary's own tests run on the real
    ephemeris.  So a test that needs the real one reads the package
    (`tonight.test.js`), and code shouldn't be slow on it: a VSOP87C call
    is about 2 ms (PR #249's tour plan asked once per aim, 4 s a plan, and
    timed out in CI's order only).
- **`bun test` follows symlinks, and walks `docs/`.**  Don't link a
  scratch directory into the worktree while running it (a link to a
  shared scratchpad ran other sessions' files and took 84 s), and rebuild
  `docs/` with `CESIUM_ION_TOKEN=` after `yarn precommit`, whose bundle
  check rebuilds it with whatever token the session holds.
- **Driving the app from a browser (headless Chromium on
  SwiftShader).**
  - Launch with `--use-angle=swiftshader --enable-unsafe-swiftshader`.
    Chromium is preinstalled in cloud sessions, so don't run
    `playwright install`.
  - `window.c` is the `Celestiary` instance: `c.ui` (ThreeUI: camera,
    renderer, `layers`), `c.scene` (`objects`, `setTarget`, `land`),
    `c.time` (`setTime(ms)`, `simTimeJulianDay()`).
  - Read state with `page.evaluate` rather than inferring it from
    pixels.
  - A body opens by its path, short or full (`#earth`, `#moon`,
    `#earth/moon`, `#sun/earth`): wait for `c._reveal.done` and
    `c._arrivals > 0`, then for `c.shared.targets.tween` to be null.  A path
    below the Sun loads as its full path (`Loader.fullPath`), so its parents
    are in the scene first; before #336 it threw "No parent obj ... for
    earth" and the reveal never ended.
  - Call the function under test directly (e.g.
    `c.ui._applyAsymptoticZoom`) instead of replaying dozens of wheel
    events: SwiftShader is slow, and a screenshot of a landed view can
    take many seconds.
  - Use small viewports and few screenshots, and put long runs in the
    background.
  - `page.screenshot` times out when the machine is busy (SwiftShader,
    other agents). Instead stop the page's loop
    (`c.ui.renderer.setAnimationLoop(null)`), call
    `c.ui.renderLoop(performance.now())` yourself, and read the canvas
    with `toDataURL` in the same task (its buffer is cleared once the
    task ends). Null `c.shared.targets.tween` before each frame, or the
    `goTo` tween moves the camera off your view.
  - **Drive the loop across tasks when the meter matters.**  The meter
    reads back through a pixel-pack buffer whose fence resolves between
    tasks: a run of `renderLoop` calls inside one `page.evaluate` meters
    its first frames and then reads nothing more, so the gain stays where
    those left it (at the Rubin seat it sat at 37 for a sky worth 5e5,
    and the frame was black with no stars: hours of hunting).  Settle
    with many short `evaluate`s of a few frames each, a few ms apart, and
    render the frame you read in the same task as its canvas read.
  - Before reading a metered view, wait for `c.ui._meterGainGoal` to
    hold for ~30 s, not a few polls. A view loaded far from its gain
    (a link with a high `ev=` starts at the dark gain) can bounce: a
    late reading of a frame whose lit pixels were clamped at 6e4 sends
    the goal up ~16× for several seconds.
  - The HDR scene buffer reads back as floats: bind
    `c.ui.renderer.properties.get(c.ui._sceneRT).__webglFramebuffer` and
    `gl.readPixels(x, y, w, h, gl.RGBA, gl.FLOAT, new Float32Array(...))`.
    It holds the frame before the atmosphere pass, pre-exposed, in
    exposure units, and it survives the task (a texture), where the
    canvas doesn't. A star's light is the sum over its pixels there.
  - A permalink's arrival tween can turn the camera seconds after you
    set a view: re-apply `lookAt` when the camera's quaternion drifts,
    and record the pose with the numbers. The Sun's glare pass veils any
    frame within 100° of the Sun from anywhere, and `_glareView` resets
    its `visible` each frame: to measure the sprites alone set
    `c.scene.objects.sun.sunLayers.enabled.glare = false`.
  - To see what one object adds to a frame, render with and without it
    (`material.visible = false`) and compare pixels at its projected
    spot, rather than reading absolute values off a starfield. Hide the
    label LODs and orbit lines first.
  - To show a change to the Cesium layers leaves a frame unchanged, A/B
    it in one page: override the method that decides (e.g.
    `c.ui.layers._lightsShow`) and render both ways. Freeze Cesium's
    tiles first (`c.ui.layers.bodies.earth.Cesium.RequestScheduler`
    `.maximumRequests = 0`, then wait for requests to drain), and render
    each side twice: low over the ground the tiles never settle on
    SwiftShader, and between two renders they otherwise change more than
    the rules do. A body whose tiles never read loaded stays warming; set
    its `shown` to measure it active.
  - Reading a half-float render target back
    (`renderer.readRenderTargetPixels`) needs a `Uint16Array`, decoded
    from half floats; a `Float32Array` comes back all zeros, silently.
  - Where a shader has a JS mirror (the Milky Way's march,
    `galaxyModel.js` `integrateRay`), iterate on its look with a CPU
    render of the mirror in bun, tone-mapped with `hdr.js` `neutral`: a
    200 px frame takes seconds, against minutes through SwiftShader.
- **The Cesium guest page's check: `yarn cesium-guest-check`**
  ([design/CesiumGuest.md](design/CesiumGuest.md#phase-1-earth-from-the-guest-page)).
  After `CESIUM_ION_TOKEN= yarn build` it serves `docs/` as the app
  (127.0.0.1) and the guest (localhost), renders Earth's layer both ways
  (`?cesium=iframe`, against `?cesium=page`), and fails if the frames at the permalink's instant
  differ or a guest frame was out of step while the camera orbits.
  `--view earth-12km`, `--wait ms`, `--out dir`; `--view earth-night
  --gibs` (GIBS through Node, the camera on the night side) compares the
  night lights, and `--nyc <slop-newyork checkout>` loads New York on both
  sides (three.js from GitHub's raw files; minutes a side).  The repo's Playwright
  doesn't know the machine's Chromium: it takes `/opt/pw-browsers/chromium`
  when that's there (`--chromium` otherwise).  To read a held frame (one
  waiting on the guest), hook `ThreeUi._drawFrame` and read the canvas
  inside it: the guest's frame lands in a message's task, not an animation
  frame's.  Its `split`, and `?perf=1`'s `scene.cesiumGuests`
  (`c.ui.layers.guestStats()`), split the round trip into the view's way
  in, the guest's frame and the way back.  `--pan deg` checks a late frame
  corrected to the camera: the guest held, its frame of one view composed
  at a view turned `deg`, against the guest's own frame there, with the
  correction and without (`guestReproject`); `--dolly f` moves the camera
  straight down to f × its height instead.
  A probe that moves the camera from the render loop (`_keepAboveGround`)
  never moves it while a frame is held, as a drag's `pointermove` does: to
  test what input does to a held frame, move the camera in a task after
  `renderLoop` returns with `_frameHeld` set (the slip of the ground under
  the clouds, design/CesiumGuest.md phase 2).
- **The Cesium guest's example host: `yarn cesium-guest-example`**
  ([design/CesiumGuestAPI.md](design/CesiumGuestAPI.md#the-example-host)).
  After `CESIUM_ION_TOKEN= yarn build` it builds `examples/cesium-guest-host/`
  (portal-netgl's `core` bundled into `vendor/`: its dist's imports have no
  extensions, so no CDN serves it to a browser as it is), serves the guest on
  localhost and the example on 127.0.0.1, answers three's jsDelivr URLs from
  node_modules, and runs `?mode=canvas` and `?mode=pass` (`--mode`): Earth's
  pixels, the credits, the host's view matrix against the frame-end's, a still
  camera posting nothing, frames corrected while the camera turns; `--out dir`
  writes the frames.  About a minute.  `--build dir` only writes the example
  (the Cesium guest workflow deploys it).  The API's fields are checked by
  `js/cesium-guest/protocol.test.js` against the doc's `<!-- fields: Type -->`
  tables, `protocol.d.ts` and what guest.js and `applyView` read: a new view
  field, status field, URL parameter or GUEST_VERSION fails it until all three
  have it (a version's row in the doc's versions table).
- **Late frames by Cesium's depth: `yarn cesium-guest-late`**
  ([design/CesiumGuest.md, late frames measured](design/CesiumGuest.md#phase-2-late-frames-corrected)).
  On the guest page only, the tiles frozen: each `--moves` (`yaw:5`,
  `fwd:200`, `yawfwd:3:500`, ...) composes the held frame at the moved pose
  and compares its exact depth with the guest's own frame there (relative
  error over the middle, and the pixels a move uncovers), and `--live deg`
  turns the camera with `?cesiumWait=0` and checks every frame against the
  ellipsoid's depth (no ion, so the ground is the ellipsoid).  The full
  frame's colour can't tell a misplaced frame from different tiles (the
  `--pan` check's 3.53 at 12 km was that); depth can.  `--fine f` scales
  the views' detail for tiles as small as ion's terrain low down: at the
  default the ellipsoid's tiles reach so far past the field that a 10° turn
  uncovers nothing.  `--zoom km` (with `--view earth-zoom`) dollies the
  camera out to `km` and back through the app's wheel path with
  `?cesiumWait=0`, and gives each frame's composition (corrected, refused,
  several frusta), its guest frame's age, and Cesium's ground against the
  ellipsoid's at the camera (depth, coverage, the limb in pixels, where the
  uncovered ground is), and the guest's frusta by height; `--near 0` is
  Cesium's own near plane, as before #409, `--unbounded` gives the guest's
  Cesium several frusta, as the M2's were.  `--zoom 300` from `--view
  earth-night-high` dives in from 2,670 km instead, and `--zoom
  300,4000,300` shakes (a list of heights, then back); each frame also
  gives the shown frame's near plane and the ground nearer than it, which
  log depth drops (the M2's hole); `--wait default` waits as the app does
  (30 and 100 ms) where `--zoom` otherwise never waits, and `--post-every
  n` makes the guest's frames older.  Several minutes a run; `--fine
  0.1` with `--live` far longer (every tile streaming on SwiftShader).
- **Cesium's depth in celestiary's context** (design/NewYorkPeer.md):
  `c.ui.layers._exactDepth(c.ui.layers.bodies.earth)` is the frame's depth
  texture with its near and log range, on the guest page or the page, and
  `c.ui.layers._terrainDepth('earth')` whether the decode wrote it.  To
  check it, read `_sceneRT`'s depth texture back through a full-screen pass
  into an R32F target after a whole frame through the loop, and compare
  with Cesium's `globe.pick` through pixel *centres* (corners read a pixel
  and a half off at grazing angles).  Before/after frames need the clock
  paused at the link's time (`;time:pause`): above 30 km the camera doesn't
  turn with Earth, so two loads a few seconds apart see different ground.
- **Cesium runs on a guest page by default** (design/CesiumGuest.md, [the
  default](design/CesiumGuest.md#the-default)): a probe that reads a body's
  widget (`c.ui.layers.bodies.earth.widget`, `Cesium`, `fadeOf` with tiles
  from the page) opens `?cesium=page`; without it a body is `remote`, its
  frames come from an iframe on `DEFAULT_GUEST_PAGE` (production's guest on
  pablo-mayrgundter.github.io, or a preview's own), and a local build
  headless should point it at a second local origin (`?cesiumGuest=http://localhost:<port>/`,
  served from `docs/`) or the body falls back to the page after 45 s.
- **The credits footer headless** (design/UI.md [the credits
  footer](design/UI.md#the-credits-footer)): a timed credit is in the line
  for 8 s from its data's arrival, and a SwiftShader screenshot with the
  scene running can outlast that, so take it as soon as the entry's
  `getComputedStyle(e).opacity` is `'1'`: on a busy page its 400 ms fade-in
  can sit at its first frame for a second or more (wait for
  `e.getAnimations().length === 0`).  Gaia's credit needs a view away from
  the Sun (from `#sun` the exposure leaves the limit near −7 and no Gaia
  star drawn); `c.scene.gaia.last.drawn` says.  Faded credits are still in
  the registry: hover `#credits-footer .credits-line` to show them, or
  click `#credits-footer .credits-more` (the info icon) for the dialog,
  which loads on that first click.
- **Layer mode's checks run on two origins:** `yarn build`, then `yarn
  layer-host` (guest `http://127.0.0.1:5480`, host
  `http://localhost:5481/host.html?guest=http://127.0.0.1:5480`).  Read
  `window.hostState` (frames, the guest's status and hello, the anchors,
  `issErrorKm` against satellite.js's own ECF, the guest's call counts:
  it must make no `clear`; `wire` and `ready`, the wire agreed, 3 with the
  port `open` on portal-netgl 0.7.0; `&wire=2` on the guest's URL holds it at 2), and the canvas with `toDataURL` after
  `window.hostFrame()` (the host keeps its drawing buffer).  Pass `t=` to pin
  the time; the DSN's links show only within an hour of now
  ([design/LayerMode.md](design/LayerMode.md#status)).
- **The sky guest's checks run on two origins too:** `CESIUM_ION_TOKEN=
  yarn build`, then `yarn sky-host` (guest `http://127.0.0.1:5482/sky.html`,
  host `http://localhost:5483/host.html?guest=http://127.0.0.1:5482&t=<ISO>&az=&alt=`;
  [design/SkyGuest.md](design/SkyGuest.md#the-check-host)).  `window.look(az,
  alt)` and `window.at(iso)` move the host's camera; read its canvas with
  `toDataURL` (it keeps its buffer), not `page.screenshot`, which times out
  while the metered guest draws its frame twice.  To reach the guest's
  `window.celestiarySky` (`c`, `metering`), find its frame by the start of
  its URL: the host's own URL carries the guest's, so `url().includes(...)`
  finds the host and `frame.evaluate` runs in the wrong page.
- **The Sun's activity view headless** (Sun.md, [the activity
  view](js/scene/Sun.md#the-activity-view)): open `?sun=euv#sun`, a link with
  `;layers:sun=euv` (which holds only near the Sun), or call
  `c.ui.sceneManager.objects.sun.sunLayers.setView('euv')`.  What it shows
  is the model's at the date, so find a moment first, in bun, with
  `flaresAt` and `cmesAt` (`sun/solarEvents.js`): at 2024-04-17 22:15 UTC
  an X6.6 flare is at 0.8 of its peak and a CME with an erupting
  prominence in its core is 3.6 radii out.  The view's exposure is the
  bare disc's (the meter's luminous disc), so it needs no settling.
- **The CMEs headless** (Sun.md, [CMEs](js/scene/Sun.md#cmes)): they are
  a chunk of their own, fetched once a CME has been in view for 1.5 s:
  `await sunLayers.loadCmeCloud()` fetches it at once, then render a
  frame.  Their pass runs only where one can show (`cmesInView`): the
  activity view round a resolved disc, or white light with the disc
  hidden.  `sunLayers.cmeDrawn` holds each CME drawn with its directions
  in view space (`d` outward, `east`, `north`; `cmeItems` is every CME in
  flight) and `sunLayers.cmeCloud.shapes` its shape: the rope's
  axis is cos(tilt) east + sin(tilt) north, and the camera along the axis
  crossed with `d` sees it face on, along the axis edge on.  The default
  35 radii is inside any CME over 32 radii out in the camera's direction,
  which isn't drawn.  `cmeCloud.debug = true` makes each particle write its
  share of the CME's electrons instead of its light: the sum of the red
  channel over a target (read as half floats, a `Uint16Array`) is the
  share that reached the frame, 0.5 each for one CME wholly in view.  A
  white-light check is `sunLayers.setView('eye')` with
  `setOcculter(1.5)`, which the meter then exposes for.
- **Earth's clouds load from NASA GIBS** a second after the date settles
  (js/scene/Planet.md#clouds). Wait on
  `c.ui.sceneManager.objects.earth.clouds.userData.map.status`
  (`tilesDone === tilesTotal`, or `loaded` for the bundled fallback)
  before reading a frame, and after `c.time.setTime(ms)` run one
  `renderLoop` before placing the camera by latitude and longitude: the
  Earth turns to the new time only when the frame animates. To compare
  with and without clouds, move the shell off its layer
  (`clouds.layers.set(31)`); its `visible` is rewritten every frame.
- **Earth's sea ice headless** (Planet.md, [sea ice](js/scene/Planet.md#sea-ice)):
  its loader is a chunk imported on Earth's first near frame, so wait on
  `c.scene.objects.earth.seaIce.userData.map?.status.ready` (a second after
  the date settles, then 8 tiles from GIBS through the pinned proxy, as the
  clouds'), with the clouds off (`applySettings({i: false})`) to see it.
  Toggle it with `applySettings({W: false})`.  To compare the globes, force
  the layer (`c.ui.layers.fadeOf = () => 1` or `0`) and render each with the
  ice on and off; Cesium's layer is `c.ui.layers.bodies.earth.seaIce`.  Pick
  a date the ice is sunlit (April for the Arctic, September and October for
  the Antarctic): at the equinoxes the poles are on the terminator.  On the
  Cesium guest page (`?cesium=iframe`) it's in the guest's frame (found by
  its URL's start): `window.cesiumGuest.seaIce.status()` (its map: day,
  ready, fade) and `cesiumGuest.body.seaIce.layer.alpha`; GIBS needs
  `page.route` there too, and a `page.route` on the host's page covers it.
  While the clock steps (`time:step=1d` in a link) the map draws the atlas:
  `map.current === map.atlasTexture`, `map.status.atlas` (`a`, `b`, `w`,
  `median`); set a date with `c.time.setTime` and give it a few frames for
  the year's file.  The footer's GIBS entry (`[data-credit="nasa-gibs"]`) leaves the DOM once
  its 8 s are up, so read it within them, or toggle `W` off and on to start
  them again.
- **Earth's months headless** (Planet.md, [the months blended by
  day](js/scene/Planet.md#the-months-blended-by-day)): celestiary's
  surface's `material.userData.monthMaps` (the `planet surface` mesh under
  `c.scene.objects.earth`) has the two slots' months and `uniforms.uMonthMix`;
  Cesium's is `c.ui.layers.bodies.earth.season` (`entries` with each month's
  share and layers, `detail` the detail's strength).  A new month's share
  grows over half a second of frames, so step frames after `setTime`.  To see
  ion's detail without ion, stub `/v1/assets/2/endpoint` with `externalType:
  'URL_TEMPLATE'` and a local tile server; `?detail=raw` shows the detail
  layer's own tiles, as before the transfer, and `?detailWorker=0` makes
  the detail tiles on the main thread (the fallback, the worker's bytes
  exactly); a `PerformanceObserver` for `longtask` in an init script counts
  what the tiles cost the main thread.  A shader mod that replaces a
  chunk another mod also replaces (`map_fragment`: the small disc's) silently
  drops the other's code, and the program fails to compile: collect
  `Shader Error` from the console.
- **Overlays and the chrome come in with the first load's reveal**
  (DESIGN.md [the first load](DESIGN.md#the-first-load)): held hidden
  until the scene is in, then faded in over about 1.3 s.  A probe that
  wants them drawn waits for `c._reveal.done`, and after a toggle calls
  `c.scene.overlays.finish()` (or steps frames) rather than reading
  `visible` mid-fade.  A probe that drives `renderLoop` by hand drives the
  fades too: they step on the time it passes.
- **The bare URL is the homepage** (DESIGN.md [homepage](DESIGN.md#homepage)):
  a tour plays, the overlays and chrome are held, and Cesium is suspended.
  A probe that wants the plain app opens a path (`#sun`) or calls
  `c.leaveHome()`; to see a tour frame, set `c.tour.playing = false` and
  `c.tour.t = ms`, and give the meter a few seconds after a jump.  The
  cards' images re-render with `node tools/home/cards.mjs` (after a build;
  `--gpu` on a real GPU; `--only eruption` for one).  A card with a `panel`
  there is a grid of views, not its link's (the eruption's four moments).
- **Post drafts: `yarn posts`** adds a draft for each new *featured*
  CHANGELOG entry (`- Featured: yes`) to `posts/drafts.md`, and checks every
  post against X's 280 (a link counts 23) and Facebook's 300 to 500 target;
  the platforms are a table in `tools/posts/text.mjs`.
  It never changes a post already in the file, so the maintainer's edits
  and statuses stay, and nothing is posted for you. The images are the
  homepage cards' or `node tools/home/cards.mjs --gpu --hash <fragment>
  --id <name> --png posts/images`, which needs a real GPU: list those for the
  maintainer to render. When the maintainer marks a post `posted` and
  pastes its URLs into its `X:` and `Facebook:` fields, `yarn changelog`
  (not `yarn posts`) joins them onto the entry in `changelog.json`, which
  is how What's new links to them. [tools/posts/README.md](tools/posts/README.md).
- **Measuring a page's requests (Playwright):**
  - `page.route` turns the HTTP cache off, so a repeat fetch shows as a
    network request. Block hosts with `--host-resolver-rules="MAP *
    ~NOTFOUND, EXCLUDE 127.0.0.1"` or CDP `Network.setBlockedURLs`, and read
    requests from CDP `Network.*` events (`fromDiskCache`, `encodedDataLength`).
  - Chromium doesn't trust the agent proxy's CA, so GIBS (allowed) fails with
    `ERR_CERT_AUTHORITY_INVALID`. Launch with `--proxy-server=$HTTPS_PROXY
    --proxy-bypass-list=127.0.0.1` and `--ignore-certificate-errors-spki-list=`
    the base64 SHA-256 of the CA's public key
    (`openssl x509 -in /root/.ccr/agent-proxy-ca.crt -pubkey -noout | openssl
    pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl enc
    -base64`). That trusts that CA only; never `--ignore-certificate-errors`.
  - For before/after renders, pause the clock once the permalink is applied
    (`c.time.setTime(ms); c.time.isPaused = true`): two renders of one build
    then match bit for bit, so any difference is the change's.
- **The star catalogue loads as brightness tiers**
  ([Stars.md](js/scene/Stars.md#brightness-tiers)): only the naked-eye
  sky and the named stars are in at scene-ready, the rest after the
  reveal.  A browser check that needs every star waits for
  `c.scene.stars.whenComplete()` (which also asks for them);
  `?starTiers=0` reads stars.dat whole, as before.  After editing
  stars.dat or starnames.dat, run `yarn stars`.
- **A permalink restores its time and view only with a camera
  quaternion (`cq=`).** Without one the whole fragment is ignored, and
  the app runs at the current real time. To test a date, set it with
  `c.time.setTime(ms)` after load. `t=now` (the homepage's Earth card)
  opens at the real time, and its `cq` turns with the body.
- **A permalink's `s=` letters flip settings from their defaults**
  (`permalink.js` `SETTINGS_DEFAULTS`): `U` in `s=` turns the Milky Way
  *off*, as `a`, `l`, `p`, `o` turn the overlays off. Harnesses that hide
  the overlays with `s=alpoU…` hide the galaxy too; use `s=alpo`, and add
  `G` to hide the galaxies' names (on by default, shown by magnitude).
- **New York's layer headless** (CESIUM.md [New York](CESIUM.md#new-york)):
  open the view with `;layers:nyc` (or click the layers control's switch,
  `[data-testid=layers-button-new-york-switch] input`) and
  `?nycGuest=http://localhost:<port>/` serving slop-newyork's checkout; a
  cross-origin module needs `access-control-allow-origin`, which
  `python3 -m http.server` doesn't send, so answer it in `page.route` through
  `route.fetch`.  Low over the ground Earth's layer stays warming on
  SwiftShader: set `c.ui.layers.bodies.earth.shown = true` to draw it.  Pause
  the clock (`;time:pause`) for frames that repeat.  Before the camera
  turned with Earth below 30 km (DESIGN.md [follow](DESIGN.md#follow)), a
  running view drifted off the island (the rewritten link's longitude moved
  0.2° west in 45 s), and a city out of view never finishes its staged
  set-up (it replays only in frames that draw it).  The city takes 2.5 to 3.5 minutes at 800x500.
- **Cesium is patched on install** (`patches/`, applied by patch-package
  from `postinstall`; [CESIUM.md](CESIUM.md#patching-cesium)).  A fix to
  Cesium goes on a branch of celestiary/cesium with its Cesium specs, then
  into the patch; never edit `node_modules` and leave it there.  `yarn
  install --ignore-scripts` skips the patches, and
  `cesiumPatches.test.js` then fails.
- **Compare Cesium with celestiary numerically: `yarn parity`.**
  - Run `yarn build` first (with `CESIUM_ION_TOKEN` set); the script
    serves `docs/` and doesn't build. `yarn parity --out parity-out`
    also writes the image pairs and `report.json`, for PR evidence.
  - It renders each view in `tools/parity/views.json` with the body's
    layer forced fully on and off, once tiles have settled, and prints
    median pixel ratios over the lit disc and terminator brightness
    profiles against tolerances. It exits non-zero on a FAIL. What it
    measures, and how to add a view: [CESIUM.md](CESIUM.md#parity-check).
  - Views are at partial phase, not full: colour-pipeline mismatches
    hide near full phase.
  - By hand, force a layer with `c.ui.layers.fadeOf = () => 1` (or
    `() => 0`), and render the same view both ways.
  - Not in `yarn precommit`: it takes minutes and needs ion.
  - `--abort regex` refuses matching ion URLs, for an asset over its
    quota (the account's Bing imagery, asset 2:
    `--abort 'api\.cesium\.com/v1/assets/2/'`).
- **Build for testing without the ion token**, `CESIUM_ION_TOKEN= yarn
  build` (an empty value overrides one in your environment; the build
  then bakes in no token), unless the task is about ion rendering.
  - ion bills its imagery (Bing, asset 2) by *sessions*, and the monthly
    quota ran out once (1038 sessions of 1000 in a week). A page with the token asks
    for one whenever the camera comes near Earth's ground, so each
    headless run, smoke test and `yarn parity` view that goes there
    costs one. Distant views don't ([CESIUM.md](CESIUM.md#cesium-ion-sessions)).
  - Without the token Earth's Cesium layer runs on the bundled Blue
    Marble and the ellipsoid, and the Moon and Mars aren't offered:
    enough for everything but terrain, detail imagery and those two.
  - `yarn parity` and the narrow-field script need the token: run them
    for a PR that changes Cesium rendering, not routinely. To test ion
    paths without spending anything, build with a dummy token
    (`CESIUM_ION_TOKEN=dummy yarn build`) and answer `api.cesium.com` in
    Playwright with a stub (`page.route`), counting the requests to
    `/v1/assets/2/endpoint`.
  - To keep Bing out of your own Playwright, abort `/v1/assets/2/` and
    let the rest of ion through (`route.abort()`).  Earth's World Terrain
    isn't deferred: without it the globe's lighting is the ellipsoid's,
    Lambert on its smooth normal, with no slopes
    ([CESIUM.md](CESIUM.md#earths-lighting-needs-the-terrain)).
- **A shader edit needs a rendered check**, not only its arithmetic: a
  compile failure (e.g. a GLSL ES reserved word such as `half` as a
  variable, #153) draws nothing and fails no unit test. Collect the page's
  console errors (`THREE.WebGLProgram: Shader Error`) in any render
  probe, or read
  `c.ui.renderer.properties.get(material).currentProgram.diagnostics`
  (`undefined` when the program compiled). `c.ui.starsDebug()` logs the
  star field's state: the exposure and metered gain with the meter's last
  reading, the limiting magnitude, the GPU's point-size range and
  fragment precision, and a few stars' sprites by the shader's law.
- **A star missing on the user's GPU and not here:** `c.ui.starProbe('Name')`
  renders and reads the star's pixel as is and with each candidate group
  hidden in turn (asterisms, expansion lines, the Milky Way, the galaxy,
  labels, the bodies), and logs the sprite's law and its clip z by
  float32. Ask the user to run it at the failing view and paste the
  output, rather than guessing the occluder from here.
- **A frame can read as empty on a real GPU and not on SwiftShader:**
  half-float values under 6.1e-5 are denormals, which a GPU may flush to
  zero (a star field at the keyed exposure is all under it), and the
  32×32 meter taps under 1% of the pixels. Never decide "nothing drawn"
  from pixel values; use the scene's readiness (`frameCanBeEmpty`).
- **A `texture()` inside a shader's loop or branch can read the wrong mip
  on a real GPU and not on SwiftShader:** implicit derivatives are undefined
  in divergent control flow, and SwiftShader computes them anyway.  The
  volumetric clouds' march read a blurred level of the mipmapped coverage
  map on an M2 and drew a skirt round every cloud that no headless frame
  showed (js/scene/atmos/clouds.md).  Read a mipmapped texture in a loop
  with `textureLod` (or `textureGrad`); to bisect a GPU-only artifact, ask
  the user for the same view with `?clouds=notemporal`, `?cesium=page` and
  on production, as that hunt did.
- **Real-GPU cost: ask the user for a `?perf=1` snapshot.** SwiftShader
  has the timer extension but its times are a CPU's emulation, so
  frame-rate questions (#189) go to the user's machine.  The overlay is
  in the PR preview: `https://celestiary.org/web/pr-preview/pr-<n>/?perf=1#<permalink>`
  (design: DESIGN.md [Perf overlay](DESIGN.md#perf-overlay)).
  - **Ask:** give the preview URL for each view that matters (e.g.
    Earth's surface looking down, the day sky with time running, space),
    and say: load it, wait about ten seconds, press **Copy JSON**, paste
    it back, one paste per view.  On an Apple GPU (ANGLE Metal) the GPU
    timer queries are per encoder, not per pass, so ask for **sync
    timing**: `?perf=sync` in place of `?perf=1`, which waits for the GPU
    after every pass and times each by the wall clock (FPS is lower;
    that's expected).  If the sum of the rows' `wall` is far under the
    frame interval, `finish` doesn't wait there: ask again with
    `&barrier=read`.  For a bisect add `&off=a,b` (keys: `atmosphere`,
    `clouds`, `nightlights`, `galaxy`, `cesium`, `meter`, `overlay`) and
    ask for the FPS in the title line with each switched off in turn.
  - **Read it:** `timer.mode` is `query` or `sync`.  In `query` mode,
    `timer.granularity` `encoder` means the GPU column is per encoder:
    don't read passes from it, nor add it up (there is no total).
    `timer.host` false means no GPU timer: use the CPU columns, the
    counts and the toggles' FPS.  Otherwise
    `timings.passes[].gpu.mean` and `.p95` are ms per frame, a pass that
    didn't run counting 0 (`runShare`); `timings.total.gpu.mean` against
    `timings.frame.intervalMs.mean` says GPU-bound (close) or something
    else (the gap: CPU, vsync, the compositor).  In `sync` mode
    (`timings.clock` `wall-synced`) `timings.passes[].cpu` is each pass's
    wall-clock cost, GPU included.  Otherwise `cpu` is the time to issue
    the pass; the meter reads back through a pixel-pack buffer
    (`pboReads`) and waits for nothing, so a big `meter` CPU time with
    `readbacks` on its row is the synchronous fallback (`?meter=sync`,
    `?hdr=0`, no WebGL2 sync objects) stalling on the GPU's backlog.  `counts.syncCalls` and `syncByName` are the calls that
    round-trip to the GPU process (`getError`, `getParameter`,
    `readPixels` ...), where the CPU waits without GPU work.
    `scene.transitions` is the last travels' preparation (design/Transitions.md):
    each task's time and the `slow` frames on the way with the steps that ran
    before them; ask for a snapshot taken right after a flight.
    `hold` is a frame waiting for a Cesium guest page's frame: wall time,
    the thread idle, outside the total (before it, `other` carried it).
    `cesium.shadow.<body>` is the second GL context, outside the total
    (in sync mode, how long it was waited on).  `counts` are per frame,
    by pass.  `gpu.unmaskedRenderer` and `devicePixelRatio` say which GPU
    and how many pixels.
  - **The `` ` `` key** opens the same overlay without `?perf=1` (with
    the render panel; DESIGN.md [performance
    panel](DESIGN.md#performance-panel)), but a Cesium layer made before
    the press has no shadow-context row: for a snapshot, ask for the
    `?perf=1` link.
  - **Add a pass's marker** when you add a pass: `perf.begin('name')` /
    `perf.end('name')` in the loop and a line in `js/perf/passes.js`.
- **Known SwiftShader quirk:** `gl_PointCoord` flips in point shaders
  that `discard` or sample a depth texture. Use depth state instead.
- **Network hosts this work needs in the sandbox:**
  - `api.cesium.com` and `assets.ion.cesium.com` (Cesium ion);
  - `trek.nasa.gov` (Moon and Mars mosaics);
  - `eoimages.gsfc.nasa.gov` and `gibs.earthdata.nasa.gov` (Earth; GIBS
    is also Earth's night lights on the Cesium layer).  Headless Chromium
    doesn't trust the sandbox proxy's CA, so GIBS tiles fetched by a page
    fail with `ERR_CERT_AUTHORITY_INVALID`: route them through Node like
    ion's (`tools/parity/parity.mjs` `routeGibs`).
  - `services.swpc.noaa.gov` (NOAA SWPC's solar-cycle series, to refresh
    `js/scene/sun/sunspots.json`: `tools/sun/sunspots.mjs`).  SILSO's
    `www.sidc.be` answers too, but its data's licence (CC BY-NC) keeps it
    out of the repo ([Sun.md](js/scene/Sun.md#activity-by-date)).
  - `gea.esac.esa.int` (the ESA Gaia archive's TAP service, for
    `yarn gaia`; its band queries take seconds, a whole-sky async job
    hours: [Gaia.md](js/scene/Gaia.md#the-query)).
  - `ssd.jpl.nasa.gov` (JPL Horizons, for ephemeris reference vectors).
    Record Horizons results as offline test fixtures with the query that
    produced them; tests never hit the network.
  - `celestrak.org` (CelesTrak's GP data, for Earth's satellites,
    `public/data/earth/satellites/` with the networks' Starlink and Iridium:
    `yarn satellites`;
    [Satellites.md](js/scene/satellites/Satellites.md#the-data)).  Fetch a
    group at most once every two hours: CelesTrak blocks clients that ask
    more, and answers a second download of a set that hasn't updated with a
    403.  A workflow refreshes it every two weeks and opens a PR from
    `auto/satellites` ([Satellites.md, kept
    fresh](js/scene/satellites/Satellites.md#kept-fresh)); such a PR needs no
    ROADMAP or CHANGELOG entry.  `yarn satellites` is the only script that asks it, and keeps the
    answers in `tools/satellites/.cache` for two hours
    (`tools/satellites/celestrak.mjs`), so a rerun asks for nothing it has
    (`--offline` asks for nothing at all).  Ask for OMM as CSV (`FORMAT=CSV`, CelesTrak's default since
    2026-05-09), never TLE: the catalogue passed five digits on 2026-07-11,
    and new objects have no TLE.  Horizons takes a TLE (`COMMAND='TLE'`,
    `TLE=` the lines), which `tools/satellites/fetchHorizons.mjs` uses to
    check the frame with Vallado's Vanguard 1, a five-digit number.
  - `eyes.nasa.gov` (NASA's DSN Now: `config.xml` for `yarn networks`, the
    DSN's snapshot only, and
    `dsn/data/dsn.xml`, the live feed the DSN overlay polls from the page,
    CORS `*`).  A page in headless Chromium reaches it through the proxy
    with the CA pinned, as below.  `deepspace.jpl.nasa.gov` (the DSN
    handbook, 810-005, with each antenna's coordinates) is refused.
  - `ssd-api.jpl.nasa.gov` (JPL's three-body periodic orbit catalogue, for
    `public/data/periodicOrbits.json`: `bun tools/periodic/fetchJpl.mjs`;
    [Lagrange.md](js/scene/Lagrange.md#three-body-orbits)).
  - `storage.noirlab.edu` (NOIRLab's image downloads: the large JPEG of
    noirlab2626d that `tools/rubin/pyramid.py` tiles for Rubin's image,
    [Rubin.md](js/scene/rubin/Rubin.md#the-imagery); its Zoomify pyramid
    sends no CORS).
  - `noirlab.edu` (NOIRLab's 3D models, for `tools/models/build.sh`'s
    Rubin telescope, and its press releases; `rubinobservatory.org` is
    allowed too).  `curl` through the sandbox proxy reaches it where
    `WebFetch` doesn't.
  - `asc-planetarynames-data.s3.us-west-2.amazonaws.com` (the IAU
    Gazetteer's per-body downloads, for `tools/places/build.mjs`; the
    site itself, `planetarynames.wr.usgs.gov`, is refused).
  - `skies.esac.esa.int` (ESA's ESASky HiPS: Hubble's and JWST's surveys,
    `properties`, `Moc.fits` and tiles, CORS `*`; the sky layer's real-tile
    check runs on its JWST NIRCam survey, [Sky.md](js/scene/sky/Sky.md)).
    CDS's HiPS host, `alasky.cds.unistra.fr`, is reachable but answers
    every static HiPS path (properties, tiles, `Moc.fits`) with a "Page
    unavailable" 404 from here, and its MocServer every MOC with a 413
    (records answer); the mirror `alaskybis` resets the connection.  A
    visitor's browser got the same 404 (2026-11-20), so don't take a CDS
    HiPS as working because its record says so.
  - `images.rubinobservatory.org` (Rubin's own HiPS, the tiles its
    SkyViewer draws: the First Look's Virgo field, CORS `*`), and
    `skyviewer.app` (the viewer's page, whose source names them).

  If one is denied, ask the user to add it to the environment's allowed
  hosts, and carry on with what doesn't need it.
- **IAU rotation constants** (`js/scene/iauRotation.json`) come from
  NAIF's `pck00011.tpc`. `naif.jpl.nasa.gov` is denied in the sandbox, but
  GitHub has byte-identical copies (e.g. `nyx-space/anise`'s
  `data/pck00011.tpc` on raw.githubusercontent.com; the table records the
  md5). `tools/iau/pckRotation.mjs` rebuilds the table and
  `tools/iau/fetchHorizons.mjs` the Horizons sub-observer fixture.
- **Parallel agents share this machine.** The shared yarn cache can
  end up corrupt when several installs run at once: if `yarn install`
  fails on a package's contents, install with a private
  `--cache-folder`. Don't `kill` browser or server processes you didn't
  start. The scratchpad directory can be shared between them too: give
  your files and directories names of your own (a prefix), not `main`
  or `before`.
- **The scene buffer is linear HDR** (js/scene/HDR.md).  Anything new
  drawn with `toneMapped: false`, whose values are meant as display
  values (a marker, a line, a label), goes through `sceneReferred()`
  (`hdr.js`), or PBR Neutral's toe will darken it.  `?hdr=0` in the URL
  forces the LDR fallback, for testing it.
- **Keep the first load lean.** `yarn bundle-check` (in `yarn precommit`)
  fails if `vsop87` is in a file the entry or the App route imports
  statically (`esbuild/firstLoad.js`), or if the first load, minified or
  gzipped, or its largest file is over its budget (`esbuild/budget.js`),
  listing the biggest contributors. A big dependency or dataset that
  the first frame can do without gets a dynamic `import()` after it, and a
  stand-in meanwhile with a hand-over that doesn't jump (the planets:
  DESIGN.md [before the ephemeris loads](DESIGN.md#before-the-ephemeris-loads)).
  In tests, `new Animation(time, null)` is "no ephemeris yet" and
  `setEphemeris(fn)` its arrival; read VSOP87C from
  `vsop87/dist/vsop87c-wasm`, since `Celestiary.test.js` mocks `./vsop`.
  A PR that lowers a number lowers its limit too, in the same PR
  (DESIGN.md [load budgets](DESIGN.md#load-budgets)).  Main sits on the
  limit, so any first-load code trips it: measure with `yarn bundle-check`
  before the commit, not in its hook.  Comments inside a shader's template
  string ship (the minifier strips only JavaScript's): keep them to a line
  and put the explanation in the JS comment or the doc.  A lazy chunk
  that imports a module the first load also has splits that module into a
  file of its own, which the first load then fetches (two more scripts and
  no fewer bytes, when the CMEs' chunk did): hand the chunk what it shares
  instead (`SunLayers` `CME_DEPS`, `CreditsFooter` `CREDITS_DIALOG_DEPS`).
- **Some data is built from other data and committed, with a test that
  fails when it drifts**: after editing a body's descriptor
  (`public/data/<dir>/index.json`: `public/data/earth/`,
  `public/data/earth/moons/moon/`) run `yarn bodies`; a place catalogue,
  `yarn places-index`; `CHANGELOG.md`, `yarn changelog`.  Colours are in
  `js/theme.js` only: a colour literal elsewhere in `js/` fails a test
  (`tools/theme/literals.test.js`). Nothing but the
  page, its scripts, the bodies' bundle and the stars loads with the page:
  a body's places, the galaxies and the changelog wait until something
  needs them (DESIGN.md [what loads when](DESIGN.md#what-loads-when)), so
  new data should too.
- **Measure the homepage's load with `yarn load-budget`** (CI's
  `load-budget` job runs it). After `yarn build` it serves `docs/` with
  gzip, loads the homepage in headless Chromium with other hosts blocked,
  and prints the requests and bytes when the scene is ready and when it has
  settled, the 15 biggest requests and the folders with the most, against
  the budget. `--no-budget` just reports. It records through a CDP session,
  not `page.route`, which switches the HTTP cache off.
- **Measuring the live site or a PR preview from here** (headless
  Chromium, `https://celestiary.org/` and
  `https://celestiary.org/web/pr-preview/pr-<n>/`):
  `yarn load-budget --url <url> --no-budget` with
  `--chromium /opt/pw-browsers/chromium --trust-ca
  /root/.ccr/agent-proxy-ca.crt` (the link, not a versioned path such as
  `chromium-1194`, which changes with the image). The sandbox's proxy re-signs
  TLS, and Chromium's own certificate store can be stale after a container
  restart (`ERR_CERT_AUTHORITY_INVALID`), so `--trust-ca` passes
  `--ignore-certificate-errors-spki-list=<base64 SHA-256 of the CA's
  public key>`, which pins exactly that CA and leaves verification on
  for everything else. By hand, in your own Playwright script,
  `openssl x509 -in /root/.ccr/agent-proxy-ca.crt -pubkey -noout | openssl
  pkey -pubin -outform der | openssl dgst -sha256 -binary | base64` gives
  the value; never `--ignore-certificate-errors`. Record with a CDP
  session (`Network.requestWillBeSent`, `loadingFinished`'s
  `encodedDataLength`) and the on-the-wire sizes are the real ones.
- **Large assets are fine in the repo**, e.g. the Blue Marble textures
  and tile pyramids. Document how each was built in
  `js/scene/Planet.md`, so it can be rebuilt.
- **New bundled data over about 1 MB goes in Git LFS.**
  - Put it under `public/large/<dataset>/`, which `.gitattributes`
    tracks. Install git-lfs and run `git lfs install` once, or the
    files are committed as plain blobs. `git lfs ls-files` lists what's
    tracked.
  - Load it with `dataUrl('large/<dataset>/<file>')` (`js/dataUrl.js`),
    never a bare relative path. Previews load large data from
    production, so a bare path 404s there.
  - A checkout without git-lfs holds pointer files, not data. Run
    `git lfs pull`.  Some tests read LFS data (`tools/stars/stars.test.js`
    reads Gaia's `index.json`) and fail on a pointer.
  - git-lfs writes its hooks (`post-checkout`, `post-commit`,
    `post-merge`, `pre-push`) into `hooks/`, the repo's `core.hooksPath`,
    whenever it runs (`git lfs install`, `git lfs pull`). They're
    untracked: never commit them. Keep `pre-push` if you commit LFS
    data, since it uploads the objects; otherwise they can be deleted.
  - A PR that changes files under `public/textures/`,
    `public/data/stars.dat` or `public/large/` gets a full preview copy;
    any other PR previews against production's data.
  - Details: DESIGN.md [data policy](DESIGN.md#data-policy).
- **Ask early for anything only the user can supply:** tokens, dataset
  access (e.g. an ion asset not in the account), allowed hosts, account
  settings. Say exactly what's needed.

## Secrets

- **`CESIUM_ION_TOKEN`** is a build-time env var and a repository secret.
  It's restricted by Referer to `https://celestiary.org/` and
  `https://celestiary.github.io/` (the site moved to celestiary.org; the
  old host redirects).  `tools/parity` and `tools/narrow-fov` send the
  github.io Referer, which the token still allows.  The Cesium guest page is
  served from `https://pmy.party/cesium-portal/` (the maintainer's
  github.io site's own domain since 2026-12; `pablo-mayrgundter.github.io`
  redirects there; `.github/workflows/cesium-guest.yml`;
  design/CesiumGuest.md), whose requests carry that Referer, so the token
  must allow `https://pmy.party/` too.
- **`CESIUM_ION_TOKEN_BLDRS`** is Bldrs' own ion token, a repository
  secret built into the Cesium guest page only
  (`.github/workflows/cesium-guest.yml`), which serves it to Bldrs Share's
  hosts when they ask for `tiles=ion` (`js/cesium-guest/tiles.js`
  `guestTiles`; design/CesiumGuest.md, "Other hosts: Bldrs Share"), so
  Share's users are metered on Bldrs' ion account, never celestiary's.  It
  must allow `https://pmy.party/`, the guest's Referer.
- Never print, log, commit or paste either token, including in PR text or
  test output.
- **Ion's error bodies echo the token:** a not-found response repeats
  the request URL, access token included. Strip response bodies before
  printing them.
- **Testing ion from Playwright:** the token needs that Referer. Route
  `api.cesium.com` and `assets.ion.cesium.com` requests through Node
  with the header set (`page.route` → `route.fetch({headers: {referer,
  origin}})`), then fulfill them with
  `access-control-allow-origin: *`.
  `route.fetch({headers})` replaces the request's headers, so spread in
  `await route.request().allHeaders()`: without it ion's bearer token is
  dropped, and its asset requests (terrain, tilesets) answer 401 while
  the token is fine. `tools/parity/parity.mjs` does this.
- **Changing a token in ion can change its value.**  Editing its allowed
  URLs gave the token a new value (2026-10-27), and every build that
  baked in the old one (production, the previews, the Cesium guest) got
  401s from ion, even with celestiary.org's Referer.  Copy the new value
  into the `CESIUM_ION_TOKEN` secret, then rebuild what serves it: Actions →
  *Deploy production* (workflow_dispatch), the Cesium guest (Actions →
  *Cesium guest*), and each open PR's preview with its next push.  To
  check a live build's token without printing it, take it from the
  deployed bundle and ask `api.cesium.com/v1/assets/1/endpoint` for the
  status code alone.
- **A session's env holds the token from when the session started.**
  After the user rotates it, ion answers 401 here. Say so, and leave
  ion-dependent checks to the PR preview.

## Verification and reporting

- **Rendering changes need visual evidence:** screenshots, or the PR
  preview at `https://celestiary.org/web/pr-preview/pr-<n>/`,
  which builds with the repository's ion token.
- **Report what you couldn't verify**, and say why (no ion access, no
  real device, a host denied). Name what the user should check on the
  preview.
- **Merges to `main` deploy to production** (`deploy-prod.yml`).

## Pull requests

- **Subscribe to PR activity as soon as the PR is open**, so CI
  failures and review comments arrive in the session. In Claude Code,
  use `subscribe_pr_activity`. Where it's available, also schedule a
  check-in about an hour out, since events don't cover everything.
  Cancel it once the PR merges.
- **Handle each event as it arrives:**
  - fix small, clear issues directly;
  - ask before changes that are architecturally significant or
    ambiguous;
  - skip events that don't need action.
- **Merge only when the user says so.** A green PR waits for their
  go-ahead, which comes one of two ways; either is enough:
  - **In a session:** the user tells the session they're talking to to
    merge it ("merge 274"), whether that's the planning session or the
    one that wrote the PR. That session merges, then leaves a one-line
    comment on the PR saying who approved it and where, so the PR's
    record is complete.
  - **On the PR:** a comment from @pablo-mayrgundter, "lgtm", "ok to
    merge" or the like. This is for approving asynchronously while lots
    of work is in flight: the decision is recorded where the change is,
    and the user doesn't merge PRs directly. Check the comment's author
    before acting on it; a comment from anyone else, a bot or an agent
    is not approval.
  - **Neither is a gate on the other:** a session told to merge doesn't
    also wait for a PR comment, and a PR comment doesn't need repeating
    in a session.
  - **Who merges an approved PR:** the session the user told to, or, for
    an approval on the PR, the session that dispatched the work. The
    dispatching session can order the merges, merge `main` into each PR
    in turn, resolve the conflicts (keep both sides of ROADMAP.md's
    *Done recently*), and wait for CI on the merged head before merging.
  - **The approval covers the PR as reviewed.** Merging `main` in and
    resolving conflicts doesn't need a new one. A later push that
    changes what the PR does does: say so on the PR and wait.
  - **An agent never merges on its own initiative**, its own PR or any
    other. Without one of the go-aheads above it says in its report that
    the PR is ready and waits.
- **Keep the PR description current:** when later pushes change what the
  PR does or fixes, update the description to match.
- **A permalink can't be a link in PR text written through the GitHub
  tools:** they wrap any word with an at sign in it in backticks, against
  stray mentions, which breaks a Markdown link round `#sun@...` and puts
  the backticks inside a code block.  Put each permalink bare on a line of
  its own: it comes out as a clean code span to copy.  A path alone
  (`...?sun=euv#sun`) links as usual.  Read the description back after
  writing it.

## Recording what you learn

- **Collaboration and debugging lessons** go in PLAYBOOK.md.
- **Architecture** goes in DESIGN.md.
- **Priorities, sequencing and cross-track decisions** go in
  ROADMAP.md; the details of each piece of work go in its issue.
- **Every PR updates ROADMAP.md for its own change**, in the same PR:
  mark the issues it closes as done in the track tables, add it to
  *Done recently*, and move the *Now / Next* items it affects. No
  separate roadmap PRs.
- **A PR that changes what users see adds its CHANGELOG.md entry**, in
  the same PR, as it adds its *Done recently* paragraph to ROADMAP.md.
  *Done recently* stays the planning record; CHANGELOG.md is the
  user-facing one, and they shouldn't drift.
  - An entry says what you can now see or do, in plain words: a
    one-line headline, a sentence or two, the PR and issue links, its
    epic, and a permalink that shows it (`Permalink: none` if you
    haven't found and opened one: don't guess). Housekeeping,
    refactors, CI and doc-only PRs get no entry, or a link in the
    month's "Behind the scenes" line.
  - **Decide whether it is featured** (`- Featured: yes`): a new thing to
    see or do, with a view to open, worth announcing. What's new shows
    only the featured entries by default ("Featured only" turns off to
    show the lesser features and fixes), the "new" count counts them, and
    `yarn posts` drafts social posts only from them. Leave it out for a
    polish or a lesser feature; a major fix can be featured.
  - **State its kind** (`- Kind: fix`): a fix is something that was
    broken, wrong or a regression, and now isn't. Anything that adds or
    improves what users can see or do is a feature, the default when the
    field is absent (`Kind: feature` is accepted; any other value is a
    build error). Kind is independent of featured, and What's new's
    "Features" and "Fixes" buttons filter on it, so a PR's entry says
    which it is: classify it deliberately, don't leave a fix without the
    field.
  - The entry links its own PR, so open the PR first and add the entry
    in a follow-up commit to it. Its `Date` is the day you write it
    (the merge day, if you know it); the entry goes at the top of its
    month.
  - The format is in [tools/changelog/README.md](tools/changelog/README.md)
    and the header of `CHANGELOG.md`.
  - Run `yarn changelog` after editing it: it rebuilds
    `public/data/changelog.json`, which the app reads. A test fails when
    the JSON is stale, so `yarn precommit` catches a forgotten rebuild.
- **Cesium layer behaviour** goes in CESIUM.md.
- **Planet rendering, and texture sources and their recipes**, go in
  `js/scene/Planet.md`.
- **Anything about the compositing library** goes in the portal repo:
  its DESIGN.md, or the gotchas in portal-layers.md.
- **Workflow tips** for future sessions go here, in *Working
  efficiently*.
