# New York as a peer guest

*Proposed 2026-12-01 ([#392](https://github.com/celestiary/web/issues/392)).  Phase 1 built (below): Cesium's exact depth from its guest page.*

Slop New York, the three.js city of Manhattan, is drawn today *inside*
Cesium's frame: Cesium calls it through `scene.externalRenderers` (our
largest Cesium patch, `celestiary/external-render-pass`), and its GL calls
replay into Cesium's recorder, which replays into celestiary
([CESIUM.md, New York](../CESIUM.md#new-york)).  This proposes drawing it
*beside* Cesium instead: a guest page of its own, composited by celestiary
into its own scene after Cesium's frame, depth-tested against Cesium's
terrain by Cesium's own depth.

```
today                                        proposed
celestiary                                   celestiary
  ← Cesium (guest page)                        ← Cesium (guest page)      ┐ both composited by
      ← New York (Cesium's external renderer)  ← New York (guest page)    ┘ celestiary, by depth
```

## Why

- **Faster.**  With Cesium on a guest page (the default since 2026-12-01,
  [CesiumGuest.md, the default](CesiumGuest.md#the-default)), the city runs
  in that page's process, after Cesium's render, in the same task.  On a
  page of its own (slop-newyork's site, so another process) it runs beside
  Cesium.  And each of its GL calls runs twice (its shadow context,
  celestiary's), not three times (its shadow, Cesium's recorder,
  celestiary's).
- **Simpler.**  No external renderer: the `external-render-pass` patch
  (1,613 lines with its specs) can go, and Cesium's state tracker no longer
  has to see the city's calls (its `resetState()` after each renderer, the
  checkpoint kept right through two levels).  What stays in Cesium's patch
  is three small changes, two of them for upstream.
- **More general.**  The city could stand on celestiary's own Earth too,
  without Cesium's layer: the ground is the city's own drape
  (slop-newyork js/ground.js), given heights by whichever globe is drawn.

## Why it wasn't done this way

When the city came in (October 2026) Cesium ran on celestiary's page, and
the only depth it handed celestiary was its distance packed into the
frame's 8-bit alpha ([distance.js](../js/scene/cesium/distance.js)): a step
of a few hundred metres to a kilometre, made for the atmosphere's haze.
That can't stand a building's foot on the terrain, or let a ridge hide part
of the city.  Drawing in Cesium's frame got exact occlusion for free.

## Cesium's depth, exact, in celestiary's context

Every GL object Cesium makes is replayed into celestiary's context, its
depth textures too.  So Cesium's depth needn't cross at all: celestiary can
sample the texture Cesium wrote, in its own context, if it knows which.

- **The guest names it.**  portal-netgl's guest has `core.idOf(glObject)`,
  the recorder's id for a GL object (the frame-end's `screenTargets` are
  framebuffers named this way).  The guest page sends the id of the depth
  texture Cesium's post-process stages sample (the scene's depth,
  `scene._view.globeDepth` or the scene framebuffer's).
- **The host looks it up.**  The replay keeps the guest's ids mapped to
  celestiary's objects (`idToHandle`), but doesn't expose it: portal-netgl
  needs `replay.handleOf(id)` (one line, a patch release; findings to its
  DESIGN.md).
- **The decode.**  Cesium writes log depth: `gl_FragDepth = log2(w − near + 1)
  / log2(far − near + 1)`, `w` the distance along the view axis
  (`czm_writeLogDepth`, `czm_vertexLogDepth`).  Its inverse needs the
  frame's near and far, which a one-frustum frame's projection carries
  (the frame-end's `projectionMatrix`, already sent for the correction).
  From `w`, celestiary's depth by its own projection: Cesium's camera is
  celestiary's (CESIUM.md, camera and light).  In 24 bits of log depth the
  step is about 1e−6 of the distance: millimetres at a kilometre.
- **What else it fixes.**  The atmosphere pass reads the terrain's distance
  from the alpha today, and only below 20 km (`TERRAIN_DEPTH_MAX_HEIGHT_M`),
  because 8 bits are too coarse higher up.  The exact depth would serve it
  at every height, and the alpha's encoding (distance.js, its post-process
  stage, `uDistanceScale`, the late frames' scales, #352) could go.

### The prototype (2026-12-01)

Headless (SwiftShader, no ion, so the ellipsoid's tiles; two origins, the
guest page the default), portal-netgl's `replay.js` patched in
`node_modules` for the run only (`handleOf(id)`, `idToHandle.get(id)`).  On
the guest page, the distance stage's `execute` wrapped to keep the depth
texture it's handed (`depthTexture`: the globe-depth framebuffer's,
DEPTH24_STENCIL8), its id from `core.idOf`.  In celestiary, with the loop
stopped on an in-step frame: `replay.handleOf(id)` is that texture in
celestiary's context; a full-screen pass samples it into an R32F target,
read back; `w = 2^(d · log2(far − near + 1)) − 1 + near`, near and far
from Cesium's one frustum.  Against `globe.pick` (Cesium's CPU ray-cast on
the loaded tiles, independent of any depth buffer) through each pixel's
centre, on a grid of 77 pixels, as relative error:

| view | depth texture, median (max) | the alpha today, median (max) |
|---|---|---|
| 12 km over the Gulf (`earth-12km`) | 5.6e-6 (9.5e-6): 7 cm at 12 km | 6.9e-3 (3.4e-2): 100 m |
| 377 m over Australia, looking to the horizon | 5.0e-4 (1.8e-3) | 1.6e-2 (4.5e-2) |

At 12 km the depth is the ray-cast's to centimetres.  At 377 m the rest is
the grazing angle: the distance changes by ~230 m a pixel row there, so a
few metres is a hundredth of a pixel, the ray through the centre against
the texel's sample.  (Through pixel corners instead of centres it read 4%,
a pixel and a half: a trap for the next check.)  From 2,000 km Earth's layer
draws nothing (the guest had no frame), as expected.

What it showed: the texture is there, in celestiary's context, every
frame, at no cost but the sampling; its id is stable (3, made once with the
framebuffer, re-made only on a resize, which the guest would send again).
What phase 1 still needs: `handleOf` in portal-netgl (a patch release), the
id in the guest's status, and in `_decodeInto` the texture wrapped for
three (its `__webglTexture`) and decoded by the drained frame's near and far
(its frame-end's projection); a late, corrected frame's depth is in its own
view, so it goes through the same correction (the old view's position, the
current camera's projection).

### Built: the exact depth in `_decodeInto` (2026-12-01)

- **portal-netgl 0.6.12** has `replay.handleOf(id)`: the host's object for a
  guest's id, null for one deleted or never made.
- **The guest page** sends its scene's depth texture's id in its status
  (`depthTexture`, `cesium-guest/guest.js` `depthTextureId`: the globe-depth
  framebuffer's, or the scene framebuffer's without globe depth), and
  `GUEST_VERSION` is 7.
- **The host** looks it up (`GuestPages.depthOf`) with the near and the
  log range from the last frame-end's projection (`near = p14 / (p10 − 1)`,
  `far = p14 / (p10 + 1)`), and the decode pass samples it, wrapped as a
  three `ExternalTexture`: `d = (2^(z · log2(far − near + 1)) − 1 + near) /
  −dir.z`, the distance along the ray.  Without an id (an older guest
  page), a projection (several frusta) or the texture, it decodes the
  alpha's distance as before.
- **Checked headless** (the same harness as the prototype, the app's own
  decode, celestiary's depth buffer read back after a whole frame through
  the loop, against `globe.pick` through 345 pixel centres), the same frame
  both ways:

  | view | exact depth, median (p95, max) | the alpha, median (p95, max) |
  |---|---|---|
  | 12 km over the Gulf | 4.2e-7 (1.2e-6, 1.8e-6): 6 mm at 15 km | 8.8e-3 (2.5e-2, 3.5e-2): 130 m |
  | 377 m over Australia, to the horizon | 3.4e-4 (1.3e-3, 2.3e-3): the grazing angle, as in the prototype | 1.3e-2 (4.9e-2, 7.2e-2) |

- **Not changed yet:** the depth is still written only below 20 km
  (`_terrainDepth`, `TERRAIN_DEPTH_MAX_HEIGHT_M`), and the alpha's encoding
  stays, for `?cesium=page` (whose Cesium context isn't the replay's: its
  depth is in its own context, not celestiary's) and for a guest that names
  no texture.  Lifting the 20 km gate is the next step, with the haze from
  orbit checked by eye; then the alpha can go.  A late, corrected frame's
  depth is drawn in the correction's view like its colour (the globe-depth
  framebuffer is a screen target), but only in-step frames were measured.

## The city's guest page

- slop-newyork serves a guest page (`guest.html` has the guest already; a
  page that speaks the host's view protocol, as celestiary's Cesium guest
  page does, `js/cesium-guest/guest.js`).  Its view: celestiary's camera in
  the city's frame (guest.js `makeGeoFrame`, `worldToEnu`), the Sun, and the
  ground's heights.
- **The ground.**  Today the city drapes itself over Cesium's terrain from
  inside Cesium (`CustomHeightmapTerrainProvider` heights through the
  hook).  As a peer it asks for heights the way a landing does
  (`requestGroundHeight`), or takes Terrarium's tiles itself, as the app's
  `?ground=terrain` does (slop-newyork js/terrarium.mjs).  Which matches
  Cesium's ground better is a question for the prototype: the drape must
  agree with the terrain Cesium draws to within the paint's 12 mm, or the
  depth test shows it.
- **Composited** by celestiary into `_sceneRT` after Cesium's decode, with
  a depth buffer holding Cesium's terrain (the exact depth, above) and
  celestiary's own geometry; the city's frame replays with the same machinery
  as Cesium's guest pages: the view posted, the frame waited for or
  corrected (GuestPages), its parts routed.
- **Its lights.**  The city's own night lights and windows are in its
  frame; Cesium's night lights stay Cesium's part.  The city black in
  Cesium's lights part today (`setOccluding`) becomes the depth test.

## What it would lose, to check

- Cesium's translucent passes over the city (water, its own atmosphere and
  fog): celestiary turns Cesium's atmosphere off and draws its own over
  both, so likely nothing; to confirm by eye at the harbour.
- Cesium's frusta: the city is drawn once, not per frustum.  With log depth
  Cesium draws one frustum near the ground; with several, the depth texture
  holds the nearest frustum's, and the frame-end has no projection.  The
  prototype measures how often that is over the city.
- The same-page fallback: with `?cesium=page`, Cesium's depth is in
  celestiary's context already (the same lookup, without the wire).

## Phases

1. **Exact depth from Cesium's guest page** (the prototype; useful alone):
   `replay.handleOf` in portal-netgl, the depth texture's id from the guest
   page, the decode in `_decodeInto`.  Checked against Cesium's own picks
   (`scene.pickPosition` on the guest page) at a few hundred pixels, from the
   ground to orbit, and the atmosphere's ridges against the alpha's.
2. **The city's guest page**: slop-newyork's page, its view and ground, the
   composite.  Checked against today's frames over Manhattan
   (`yarn cesium-guest-check --nyc`), and timed on the M2 (`?perf=1`).
3. **Retire the hook**: New York off `externalRenderers`; the
   `external-render-pass` patch dropped (or proposed upstream as a general
   hook, separately); the alpha's distance retired if phase 1 serves the
   atmosphere at every height.

## Open questions

- Heights for the drape: the host's (Cesium's tiles, asked by message) or
  Terrarium's (the guest's own)?
- One wait for two guest pages, or each its own?  The frame waits for both
  (lockstep), or composes a late one corrected (CesiumGuest.md, phase 2).
