# New York as a peer guest

*Proposed 2026-12-01 ([#392](https://github.com/celestiary/web/issues/392)).  Phase 1 built (below): Cesium's exact depth from its guest page, then on the page too and at every height, the alpha's distance retired.*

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
frame's 8-bit alpha (`cesium/distance.js`, retired since: [CESIUM.md, atmospheres](../CESIUM.md#atmospheres)): a step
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
  stage, `uDistanceScale`, the late frames' scales, #352) could go.  (Both
  done: below.)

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

- **Then not changed:** the depth was still written only below 20 km
  (`_terrainDepth`, `TERRAIN_DEPTH_MAX_HEIGHT_M`), and the alpha's encoding
  stayed, for `?cesium=page` and for a guest that names no texture.  Both
  went next (below).

### Built: at every height, on the page too, the alpha retired (2026-12-01)

- **At every height.**  `_terrainDepth` is now "the frame has Cesium's
  exact depth, and the crossfade is over": no height gate.  The 20 km gate
  was for the alpha's 8 bits; the depth texture is exact from the ground
  to as far as Earth's layer draws.  While the terrain's depth is written,
  the ground sphere's isn't (`_writeGroundDepths`), as below 20 km before;
  during the crossfade (`_drawFadingSurfaces`) neither changes.
- **On the page too.**  `?cesium=page` records Cesium through the same
  NetGL machinery, a same-page link (`makeNetGLImmediateLink`) whose
  replay makes every GL object in celestiary's context: its depth texture
  is there, as the guest page's is (the "its depth is in its own context"
  above was wrong).  `cesium-guest/depth.js pageDepth` takes the texture
  by the recorder's id (`body.guest.core.idOf`, the link's
  `replay.handleOf`) and the near and far from the scene's one frustum
  (`frustumCommandsList`, as portal-netgl's `cesiumFrameEnd` reads them),
  right after the day frame's render; `CesiumLayers._exactDepth` picks it
  or `GuestPages.depthOf`.
- **One frustum everywhere.**  Measured from 12 km to 300,000 km, Cesium
  drew one frustum each time: near is the camera's 0.1 m up to 2,000 km at
  least (far 9.2e6 m there, a ratio of 1e8 against log depth's 1e9), and by
  20,000 km near has moved out to the globe's bounding distance (19,916 to
  33,010 km).  Earth's layer draws out to its mesh range (500 radii, 3.2
  million km, at the initial field) or until it's under 2 pixels in radius.
  A frame of several frusta would take the ground sphere's depth (no
  projection, `depthOf` null), as would a guest page before `GUEST_VERSION`
  7.
- **The alpha retired.**  With both paths exact, the distance stage
  (`distance.js`, Cesium's one post-process stage), `uDistanceScale`,
  `decodeDistance` and the late frames' scales (#344's `_sent`,
  `drainedView`, `_frameDistanceScale`) went.  Cesium now runs no
  post-process stage, so its frame is its globe-depth framebuffer copied to
  the screen, a full-screen pass less in every Cesium frame (the night
  lights' too), and its alpha is coverage again.  Mars's tileset: Cesium
  makes its globe-depth framebuffer whenever the context has depth
  textures (`View.js`), globe or not, so `depthTextureId` finds a tileset's
  depth the same way; not checked on Mars here (no ion: Mars and the Moon
  aren't offered without the token).  **The break:** a guest page before
  `GUEST_VERSION` 7 (none deployed since #399) now gives no terrain depth
  at all, so its ridges over the sphere's horizon read as sky (#141's bug)
  until it updates; production's guest page deploys with main, and a PR
  preview loads its own.
- **Checked headless** (the same harness, celestiary's depth buffer after a
  whole frame through the loop against `globe.pick` through 345 pixel
  centres, the guest page; no ion, so the ellipsoid), relative error,
  median (p95, max):

  | view | now | main |
  |---|---|---|
  | 12 km over the Gulf | 3.4e-7 (8.5e-7, 1.3e-6) | the same (exact since phase 1) |
  | 40 km over the Gulf | 3.4e-7 (1.0e-6, 1.7e-6) | 4.5e-3 (6.0e-3, 6.2e-3): the sphere's depth, 190 m |
  | 40 km over Australia, to the horizon | 7.3e-5 (4.1e-4, 1.5e-3) | 7.6e-3 (2.0e-2, 6.1e-2) |
  | 400 km over the Gulf | 1.2e-6 (4.0e-6, 5.9e-6) | 5.1e-4 (1.2e-3, 1.4e-3) |
  | 400 km over Australia, to the limb | 8.1e-5 (2.7e-4, 9.6e-4) | 3.7e-3 (1.2e-2, 2.2e-2) |
  | 377 m over Australia, to the horizon | 3.4e-4 (1.3e-3, 2.3e-3) | the same |
  | 2,000 km, the limb | 9.9e-5 (3.5e-4, 4.6e-4) | 2.4e-3 (5.0e-3, 7.6e-3) |
  | 20,000 km; 100,000 km; 300,000 km | 3.2e-5; 1.5e-4; 3.0e-5 (51, 4 and 1 pixels on the globe) | |

  `?cesium=page`: 3.1e-7 at 12 km, 3.9e-7 at 40 km, 1.1e-6 at 400 km,
  6.9e-5 at 2,000 km.  The sphere's depth was off because the sphere isn't
  Cesium's ellipsoid (the camera is placed at the same height over each,
  so they meet under it and part away from it); the rest at the limb is
  the grazing angle, a pixel's centre against the texel.
- **The haze**, the same frames with the atmosphere on, the clock paused
  at the link's time, main against this: from 2,000 km identical (the limb
  too); from 400 km, over the Gulf and over Australia to the limb, within
  one level everywhere; from 40 km over the Gulf within three levels (193 of
  76,400 pixels over two), and over Australia to the horizon within six,
  the haze in the band below the horizon a shade darker (half a level on
  average), where the ellipsoid's distance replaced the sphere's; at 377 m
  identical.  Not visible side by side.  No rings or speckle: those
  were the alpha's steps, and there are none now.  (A first pair without
  the clock paused differed by up to 62 levels at the clouds' edges: Earth
  turned under the camera between the two loads.)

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
  celestiary's context already (the same lookup, without the wire; built,
  `pageDepth`, below).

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
   hook, separately).  (The alpha's distance is retired already: below.)

## Open questions

- Heights for the drape: the host's (Cesium's tiles, asked by message) or
  Terrarium's (the guest's own)?
- One wait for two guest pages, or each its own?  The frame waits for both
  (lockstep), or composes a late one corrected (CesiumGuest.md, phase 2).
