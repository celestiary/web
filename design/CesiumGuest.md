# Cesium as a cross-origin guest

*Proposed 2026-10-24; phases 0 to 4 built.  **The default since
2026-12-01**: every body's Cesium runs on a guest page, `?cesium=page` for
Cesium on celestiary's own page, and a body whose guest page fails, or
doesn't answer in 45 s, falls back to it (below, "The default").*

**Decided (2026-10-24; hosting revised 2026-10-27; the default 2026-12-01):**
- the guest is served from a site of its own, so it runs in a process of
  its own: pablo-mayrgundter/cesium-portal's Pages,
  `https://pablo-mayrgundter.github.io/cesium-portal/` (Hosting, below).  A
  subdomain of celestiary.org, the first choice, would be the same site,
  and the M2's numbers (phase 1) showed a guest on celestiary's thread only
  adds the wait;
- the aim is a demo of Cesium cleanly hosted and minimally modded: the
  guest page is stock Cesium plus the fork's few patches, with
  celestiary's look carried by settings and its own shaders, and nothing
  of celestiary's reaching into Cesium;
- lockstep first (A, below); reprojection later.

**For a host other than celestiary** (2026-12-02): the page's contract, its
URL parameters, messages, frames, colour, depth and versions, with types and
a standalone three.js host, is [CesiumGuestAPI.md](CesiumGuestAPI.md), and
`v<GUEST_VERSION>/` on cesium-portal's Pages is the copy to pin (Hosting,
below).

## What and why

Today Cesium runs in celestiary's own page, against a shadow context, and
`makeNetGLImmediateLink` replays each call into celestiary's context as it is
recorded ([CESIUM.md, Architecture](../CESIUM.md#architecture)).  The
proposal is to move Cesium into a page of its own:

- served from our Cesium fork's GitHub Pages (celestiary/cesium), not
  celestiary's;
- embedded by celestiary as an iframe on another origin;
- talking to it over portal-netgl 0.6.x's cross-origin wire.

Two reasons:

1. **Evaluate 0.6.x on a heavy guest.**  Wire 2, the port, slices,
   `shadowDraws: false` and host reprojection (0.6.0 to 0.6.4) have been
   tested with one guest: celestiary's orbits inside netmap's deck.gl globe,
   about 120 calls and 12 to 50 KB a frame ([LayerMode.md,
   Cost](LayerMode.md#cost)).  Cesium is that reversed: celestiary hosts, and
   the guest streams tiles, textures, a log depth buffer and full-screen
   passes.  It is also the guest that portal's DESIGN.md calls the reason
   the same-page link exists.
2. **Cesium out of celestiary's page.**  Celestiary's page keeps only the
   composite: the stencil, the decode, depth, the atmosphere.  Cesium, its
   assets and the ion token are served from the guest's origin.  Later,
   the guest can be built against the fork's own engine rather than
   patched npm packages (Hosting, below), which would retire patch-package
   and reach Cesium's prebuilt workers, which a patch can't ([CESIUM.md,
   Patching Cesium](../CESIUM.md#patching-cesium)).

## What crosses today, synchronously

Everything below is a direct call from `CesiumLayers.js` into the widget,
inside celestiary's frame.  Across an iframe each one becomes a message,
and most of it moves into the guest page.

| Today (same page) | Across the iframe |
|---|---|
| `_setCesiumView`: camera position, direction, up, right, fov, far; light direction; `skyAtmosphere.brightnessShift` (the crossfade); screen-space error (`detail`) | One per-frame view message, in ECEF, computed in doubles by celestiary as now (`frames.js` stays in celestiary). |
| `link.frame(() => widget.render())`, then `resetState()` | The guest renders on the view message; its batch is replayed in `composite()` with the same screen policy (stencil, premultiplied-over, depth-only clears, `screenFramebuffer` onto `_cesiumRT`). |
| The night-lights frame: layer alphas, `baseColor`, `enableLighting` flipped, a second `render()` | The guest renders both in one batch, as two [sub-frames](https://github.com/pablo-mayrgundter/portal/blob/main/packages/portal-netgl/DESIGN.md#sub-frames), tagged; the host replays the first before its decode and the second into the lights target. |
| `globe.getHeight` / `tileset.getHeight` every 200 ms; `groundHeightAt` on landing | A request and a reply.  The 200 ms sampling is already asynchronous in effect; landing's height (`Scene.js` `goTo`) would use the last answer, or wait for one. |
| `tilesLoaded`, the warming and the fade | A status message per frame. |
| Credits written into a DOM container | Credits sent as data (text, link, logo URL) and drawn by celestiary.  Never the guest's HTML. |
| `Ellipsoid.default` switched per body | Gone: one iframe per body, each with its own realm. |
| Imagery choices (ion or bundled, the month's Blue Marble, Bing below its altitude) | Guest-side, driven by the view (date, altitude). |
| Earth's sea ice: the node's map put in as an imagery layer (`syncCesium`) | The view's `seaIce`, the day the host's map shows and the `W` setting; the guest fetches that day from GIBS itself (phase 4, below). |
| New York, nested in Earth's widget (`newYorkGuest.js`, `netglLean.js`) | Moves into the guest page with Earth.  See the risks below. |
| `?perf=1`'s `cesium.shadow.<body>` timer | The guest's own stats, reported as layer mode's `layer:stats` are. |

What stays in celestiary: `frames.js`, the stencil shell, the depth save and
restore, the decode into exposure units (`bodyGain`, `exposureOf`), the
ground proxies, the clouds, the atmosphere pass, activation
(`_visibleAt`), and the layers control.  `bodies.js` splits: the radii and
gains stay with the host, the data sources go with the guest.  `relief.js`
and `encoding.js`'s shader halves go with the guest.

Since then, beside the table:

- **Cesium's depth texture, by id** (`GUEST_VERSION` 7): the status names the
  scene's depth texture (`depthTexture`, `core.idOf`), which the replay made
  in celestiary's context too; the host samples it for the exact depth
  (`GuestPages.depthOf`, [NewYorkPeer.md](NewYorkPeer.md#built-the-exact-depth-in-_decodeinto-2026-12-01)).
  Nothing more crosses: only the id.
- **Less crosses since #392's phase 2:** the view's `distanceScale` and the
  frames' distance in alpha are gone (the guest runs no post-process stage;
  its alpha is coverage), as the host reads Cesium's depth at every height
  ([NewYorkPeer.md](NewYorkPeer.md#built-at-every-height-on-the-page-too-the-alpha-retired-2026-12-01)).
  `GUEST_VERSION` stays 7: a host of 7 reads this guest's depth texture and
  ignores its alpha's value; a guest of 7 to this host sends a distance in
  alpha the host ignores.

## The hard part: lag

CESIUM.md and portal's lessons both name lag as the reason for the
same-page link.  The host draws its stencil shell, atmosphere, clouds and
labels at the current camera.  A guest frame drawn for the previous view
slides against all four.  There are two ways to close the gap, and they
can be combined.

**A. Lockstep.**  Celestiary updates its camera at the start of its frame,
posts the view, and draws the frame when the guest's batch for that view
lands (netmap's `requestGuestFrame` measured 21 ms view → shown at rest,
on SwiftShader).  There is no lag at all, but celestiary's frame rate
becomes the guest's, plus one round trip.  Celestiary can't block on a
message, so this means splitting `renderLoop` into "post the view" and
"draw on arrival", with a time-out that falls back to the last frame.

**B. Host reprojection** (0.6.3 to 0.6.4).  It is exact for geometry, which
is what a globe is, but 0.6.x's rule doesn't fit Cesium in four ways.
Each one is a portal change to make and test:

1. **Which draws to correct.**  0.6.x applies C to draws to the screen,
   and the identity to the guest's own framebuffers.  Cesium draws its
   scene into its own framebuffer (the globe-depth target) and then copies
   it to the screen with a full-screen quad.  So the rule corrects the
   copy (moving it) and none of the globe.  Cesium needs the reverse:
   - correct draws into its screen-sized scene framebuffers;
   - leave its viewport-quad passes alone.

   0.6.4's opt-in, where a shader that declares `netgl_reproject` isn't
   wrapped, lets the fork opt its viewport quads out.  The framebuffer
   rule needs a new hint: the guest names its screen-equivalent targets,
   or the replay treats a target at the drawing buffer's size as the
   screen.
2. **Whose projection.**  C = VP_now · VP_f⁻¹ assumes that the guest
   projects with the matrix the host sent.  Cesium makes its own frustum
   (its near and far, and several frustums when log depth is off), so
   the host needs the guest's projection for each sub-frame.  The frame-end
   (or each sub-frame's) would carry it.
3. **Log depth isn't corrected** (DESIGN.md, Host reprojection, Limits).
   This matters only inside Cesium's frame and in the terrain depth
   celestiary reads (below 20 km until #392, at any height since), and it
   is off by one frame's camera move.
4. **Uncovered edges.**  Cesium culls tiles by the old frustum.  On a pan,
   the strip that comes into view has no tiles.  Inside the stencil, that
   strip is a hole: celestiary's own surface is hidden there.  Overscan
   helps: the guest renders a slightly wider field, and C already
   carries the projection change.  The cost is a little resolution, or a
   larger guest canvas.

Screen-space content gets no correction, as the DSN's lines didn't
(fixed for celestiary's own shaders in 0.6.4).  Cesium draws little of
it here: the sky atmosphere, and labels it doesn't draw.

Recommendation: build A first, because it is correct by construction and
measures the round trip honestly.  Then add B for when the guest falls
behind, which is what 0.6.x's reprojection is for.

## Risks

- **Tile streaming over the wire.**  At rest a Cesium frame should be small:
  checkpoint and draws, no uploads.  While tiles stream, every imagery tile
  is an `ImageBitmap` posted at once in a batch of its own (`urgent`), plus
  terrain vertex buffers.  Nobody has measured how many bytes a second
  that is.  Phase 0 measures it.
- **New York.**  The city's set-up is millions of triangles, staged a chunk
  a frame (`stageLink`).  Today none of that is copied.  Across the iframe,
  every chunk crosses, and a New York call then runs on three contexts
  and crosses two encodings ([portal DESIGN.md, Nested
  guests](https://github.com/pablo-mayrgundter/portal/blob/main/packages/portal-netgl/DESIGN.md#nested-guests-cesium-drawing-new-york)).
  It should move last, and only if the measurement allows.
- **Several bodies.**  One receiver serves one transport, and one
  iframe per body is the simple fit.  It loads Cesium once per body
  (memory), which an iframe per body *in range* limits.
- **The shadow.**  `shadowDraws: false` needs a guest that reads none of
  its pixels.  Cesium reads them for picking and camera collision.
  Celestiary turns Cesium's inputs off and takes heights from CPU picks,
  so it should hold, but that is to be checked.  It is also a win on the
  same page now, halving the GPU work of a globe (CESIUM.md's perf
  follow-up).  `makeNetGLCesiumGuest` doesn't pass the option through
  yet.
- **Credits.**  ion's terms want them shown.  Rendered by the host from
  data, they stay correct only if the guest sends them each time they
  change.
- **Trust.**  The host executes the guest's GL.  Celestiary takes a guest
  only from origins on a built-in list (as `js/layer/origins.js` does for
  hosts).  A `?cesiumGuest=` URL for previews picks from that list, and
  can't add to it.

## Hosting

**Since 2026-12 the guest is served from `https://pmy.party/cesium-portal/`.**
The maintainer's github.io site took its own domain, and
`pablo-mayrgundter.github.io/…` answers 301 there, so a guest loaded from the
old address runs on `pmy.party`.  celestiary didn't know that origin
(`CESIUM_GUEST_ORIGINS`), ignored the guest's handshake and fell back to Cesium
on its own page after 45 s: Earth's ground came in half a minute late, in
every `tiles` mode, on production and the previews alike.  `DEFAULT_GUEST_PAGE`
and the previews' guest now name `pmy.party`, both origins are on the lists,
and the ion tokens must allow `https://pmy.party/` as a Referer.  The older
text below says `pablo-mayrgundter.github.io` for the same site.

celestiary/cesium's Pages would serve at `celestiary.github.io/cesium/`,
which redirects to **`celestiary.org/cesium/`**: celestiary.github.io has
the custom domain, so the org's project sites inherit it (checked with
curl, 301).  That is the *same origin* as production celestiary, so the
fork's Pages alone don't give a cross-origin guest.  The options:

| Where | Origin vs celestiary.org | Process (Chromium) | ion token | Notes |
|---|---|---|---|---|
| `celestiary.org/cesium/` (the default) | same origin | same | works as is (Referer under `celestiary.org/`) | The iframe could even link synchronously (`contentWindow`), with zero lag.  It doesn't test the wire. |
| A subdomain, e.g. `cesium.celestiary.org` (the fork's Pages with a CNAME) | cross-origin, same site | same process | add the subdomain to the token's allowed URLs | Wire 2 and the port, with no cross-process IPC.  Needs a DNS record. |
| Another site (e.g. a `*.github.io` without a custom domain) | cross-site | separate process | add it to the token, or a separate token | The netmap case: the heaviest transport.  It is already being measured there for a light guest. |

celestiary's PR previews (`celestiary.org/web/pr-preview/…`) sit on the same
origin as production, so they compare the same way.

**The choice (2026-10-27): another site.**  celestiary.github.io itself is
no good: every path there answers 301 to celestiary.org's (the org's user
page holds the custom domain), so an iframe pointed at it ends on
celestiary.org.  pablo-mayrgundter.github.io has no custom domain, and each
`*.github.io` is a site of its own (the public suffix list), so the guest
gets a process of its own there, as netmap's orbits do the other way
round.  The repository `pablo-mayrgundter/cesium-portal` holds only what
CI deploys to its `gh-pages`:

- `.github/workflows/cesium-guest.yml` builds celestiary and pushes the
  guest's files (`cesium-guest.html`, `cesium-guest/`, `cesium/`, no source
  maps) with the `CESIUM_GUEST_DEPLOY_KEY` secret, a deploy key with write
  access there.  Without the secret it deploys nothing.
- main goes to the root: `https://pablo-mayrgundter.github.io/cesium-portal/cesium-guest.html`,
  the default for `?cesium=iframe`.
- main goes to `v<GUEST_VERSION>/` too (origins.js), for hosts outside
  celestiary ([CesiumGuestAPI.md](CesiumGuestAPI.md#the-page-and-its-url)):
  main's latest while main speaks that protocol, left as it is after.  The
  root's deploy excludes `/v[0-9]*/` from its clean-up, and fails if its own
  folder ever has one.  The protocol's types and the example host go beside
  each copy (`cesium-guest-protocol.d.ts`, `example-host/`).
- A PR goes to `pr-preview/pr-<n>/`, removed when it closes.  A celestiary
  preview loads its PR's guest with
  `?cesium=iframe&cesiumGuest=https://pablo-mayrgundter.github.io/cesium-portal/pr-preview/pr-<n>/`.
- ion's token must allow `https://pablo-mayrgundter.github.io/` (the
  guest's requests carry that Referer), or the guest has no terrain.

**The guest page's source is celestiary's** (`js/cesium-guest/`, its own
esbuild build into `docs/cesium-guest/`, as layer mode's page is), and only
its hosting is elsewhere.  This proposal first put the source in the fork.
Building phase 1 showed why not: the guest runs the same code as
celestiary's own Cesium layer, its widget set-up, imagery, ion requests,
heights and shaders (relief, the encoding, until #392 the distance in alpha), with
bun tests beside it.  So that code is one module, `cesiumBody.js`, which
both paths drive.  In the fork it would be a copy, or a package to
publish, and the two layers would drift.  What the guest's site serves is
the build: `cesium-guest.html`, `cesium-guest/` and Cesium's assets
(`cesium/`), deployed from celestiary's CI as `deploy-prod.yml` deploys
to celestiary.github.io.  The Cesium in it is still npm's 1.145 with
`patches/`; building it against the fork's branches instead is a later
step.

## Phase 0: what was measured

Headless Chromium on SwiftShader, 480×300, 2026-10-24.  The probe wraps
Earth's link transport.  It counts each call the recorder posts (sliced,
as wire 2 would ship it), each argument's own bytes, and the images.  It
also counts every readback on every WebGL2 context from page load.  Earth
ran on its bundled imagery and the plain ellipsoid: this session's ion
token was stale (ion answered 401), so World Terrain, Bing, the Moon and
Mars weren't measured.

| View | Calls a frame | KB a frame (clock running; held) | Set-up to settled |
|---|---|---|---|
| Earth from 20,000 km | 208 (199 held) | 3.8; 3.4 | 32 MB in 10 to 17 s, all one `texImage2D` |
| Earth at 12 km, over the Gulf | 263 (259) | 5.9; 5.6 | 33 MB, 2 images |
| Earth at 6.5 km, Everest | 530 (497) | 15.5; 14 | 35 MB, 3 images |

- **At rest Cesium's frame is light**, the size of the orbits layer's
  frame in netmap (about 120 calls, 12 KB).  On wire 2 it is one message a
  frame of a few KB.  It has no uploads, only the checkpoint, uniforms and
  draws.
- **The set-up is one big image.**  The month's Blue Marble goes up whole,
  in one 32 MB upload.  Across an iframe that is a 32 MB
  `ImageBitmap` clone, in a batch of its own, at load and at each month's
  change.  Streaming imagery tiles from ion would be many small images
  instead.  That is still to be measured with a working token, on the
  preview or locally.
- **No readbacks.**  Nothing read Cesium's shadow, in any view, with or
  without the shadow's draws.  This held from page load, Cesium's
  construction included.
- **`shadowDraws: false` holds.**  With the instant pinned
  (`c.time.setTime`, paused, the tiles settled again), Earth from orbit
  is bit for bit the same with and without the shadow's draws (0 of 115,680
  pixels).  At 12 km 4 pixels differ, by 1 (an earlier run, with the clock
  unpinned).  At Everest the frame is celestiary's volumetric cloud deck, and
  differs by at most 8 levels; that isn't Cesium's.  SwiftShader drew 4 to 7%
  more frames without the shadow's draws.  A real GPU's gain needs `?perf=1`
  on the preview.  So celestiary turns them off (`?cesiumShadowDraws=1`
  turns them back on), on portal-netgl 0.6.5.
- **New York isn't measured.**  The city's set-up stages a chunk a frame,
  and only in frames that draw it.  After 25 minutes on SwiftShader, 24,388
  of its queued messages were still waiting: the probe's camera, landed
  over Lower Manhattan, wasn't looking at the city.  The city is about
  140 MB built (CESIUM.md), which bounds what its set-up would carry across.

## Phase 1: Earth from the guest page

Built 2026-10-27, behind `?cesium=iframe` (`?cesiumGuest=<url>` for a copy
on another allowed origin; `?cesiumWait=<ms>` for the wait, 100 by
default then, 30 since phase 2).  The same-page layer stays the default and is unchanged.

**One code path, two transports.**  `js/scene/cesium/cesiumBody.js` is
everything done to a body's Cesium widget: `createWidget` (the imagery,
ion's terrain, the lighting, `depthTestAgainstTerrain` for the depth the
host reads), `applyView` (the
camera, the frustum, the detail, ion's imagery, the month, the Sun, the
earthshine), `sampleGround` and `tilesReady`.  CesiumLayers computes a
frame's view as plain data (`_viewOf`).  On the page it calls `applyView`
and renders through the immediate link, as before.  For the guest it
posts the same view.

**The page** (`public/cesium-guest.html`, `js/cesium-guest/guest.js`):
- It loads Cesium and portal-netgl, takes messages only from an allowed
  host (`origins.js` `CESIUM_GUEST_HOSTS`: celestiary.org,
  celestiary.github.io, local development), and pins
  `parentTransport` to it.
- It makes the body's widget at once, with `shadowDraws: false`, and says
  NetGL's `netgl:ready`.  Wire 2 and the port are agreed in the handshake.
- On each `cesium:view {viewId, view}` it applies the view and renders.
  The frame-end carries the `viewId`.  Then it sends `cesium:status
  {viewId, tilesLoaded, groundHeight, credits?}` on the port, after the
  frame.  The credits go only when they change, as plain items
  (`credits.js`: text, http(s) links, https or data images), never HTML.
- `?data=` is celestiary's data base (the Blue Marble), taken only on an
  allowed host (`dataUrl.js` `setDataBaseUrl`).  `?month=` is the
  first view's month.

**The host** (CesiumLayers `_loadGuest`):
- The iframe is laid out at the frame's size but hidden.  The guest's
  Cesium sizes its canvas from its page, which `display: none` would leave
  at 0.
- portal-netgl's `makeNetGLHostReceiver` runs on `iframeTransport`, pinned
  to the guest page's origin.  It has the same replay config as the link
  (`_replayConfig`: `_cesiumRT` for the screen, the stencil, premultiplied
  over, depth-only clears).
- At the end of `beforeRender` it posts the view (`_postGuestViews`), one
  in flight a body.  `composite()` drains the receiver where it would
  render Cesium.
- The status sets `tilesLoaded` (the warming and the fade), the height
  under the camera, and the credits, drawn with celestiary's own elements.

**Lockstep.**  `beforeRender` posts the view.  ThreeUi's `renderLoop` then
renders celestiary's scene into `_sceneRT` and stops before the composite
while a guest's view is out (`CesiumLayers.awaitingGuests`).  The guest's
frame is needed only from the composite on, so the GPU draws celestiary's
scene while the guest computes its frame.  Before #310 the wait came before
the scene's render, and the two ran one after the other.  The receiver's
`onFrame` for that view's id calls `ThreeUi.resumeFrame`, which draws the
frame in the message's task.  After `guestWaitMs` the next loop draws with
the last frame in, and the view stays out: the next is posted only when it
lands.  So a slow guest gives "latest frame", never a backlog of views.

**Checked** (`yarn cesium-guest-check`: headless Chromium on SwiftShader,
480×300, the app on 127.0.0.1 and the guest on localhost, two sites, so
another process; ion, GIBS and analytics refused; 2026-10-27):

- **The same frame.**  Earth from 20,000 km at the permalink's instant,
  pinned: 0 of 115,680 pixels differ between Cesium on the page and Cesium
  from the guest page.  At 12 km over the Gulf, where the guest streams the
  Blue Marble's tiles from celestiary's origin, 585 differ, by one level:
  less than two runs of one build differ.
- **In step under motion.**  With the camera orbiting Earth every frame for
  20 s, every frame drew the guest's frame of its own view: from 20,000 km
  147 of 147 with a 100 ms wait, 141 of 141 with 3 s; at 12 km 107 of 107.
  A view's round trip, posted to its frame in, was 5 to 7 ms from orbit and
  9 ms at 12 km.  celestiary drew 7.0 to 7.4 frames a second from orbit,
  against 6.65 to 6.8 with Cesium on the page, and 5.35 against 6.2 at
  12 km.  The frame rate is celestiary's own drawing on SwiftShader, not the
  wait.
- **The wire.**  Version 2 with the port open; each guest frame is one
  batch.
- **The refactor.**  The same-page layer is unchanged: Earth from orbit is
  bit for bit the same before and after, at a pinned instant.  At 12 km the
  two builds differ by at most one level, as two runs of one build do.

**Not yet, in iframe mode** (as phase 1 left it; phase 4 below does the
first four):
- the night lights: their frame is a second render with other settings.
  It needs the receiver to drain one sub-frame at a time;
- New York;
- the Moon and Mars, which stay on the page;
- the terrain height at a landing place (`groundHeightAt`), which needs a
  request and a reply.  The height under the camera comes with each
  status;
- the sky's crossfade for a body that draws its own atmosphere (none does);
- the `?perf=1` rows of the guest's own cost (#310 added the round trip's
  split, `scene.cesiumGuests`).

**On a real GPU** (the maintainer's machine, PR #309's preview, guest page
on the same origin, 2026-10-27): Earth from the guest page with ion's
World Terrain and the preview's ion token: the Grand Canyon by day, with
celestiary's clouds over Cesium's terrain, and by night looking up, the
horizon's glow and the stars.  Mars beside it, at the same time, is still
Cesium on celestiary's own page (only Earth goes to the guest in phase 1),
its terrain under celestiary's atmosphere.  No night lights on the guest's
Earth, as expected.

**Its cost on the M2** (`?perf=1`, the Grand Canyon from 2.5 km, 1470×838,
the guest on the preview's own origin, portal-netgl 0.6.4, 2026-10-27;
ANGLE Metal times the GPU per encoder, so only the CPU columns and the
counts are read):

| | iframe | same page |
|---|---|---|
| Frames a second (mean; 5th percentile) | 24.7; 7.4 | 27.8; 8.2 |
| Frame interval, mean | 40.6 ms | 36.0 ms |
| `cesium.replay` CPU, on celestiary's thread | 1.3 ms | 6.3 ms |
| Waiting for the guest's frame (`other` CPU) | 12.6 ms | 0.1 ms |
| Cesium's draws replayed | 177 | 177 |

- Cesium's own work left celestiary's thread: 5 ms a frame.  The wait for
  the guest's frame costs more, 12.6 ms, so the frame is 4.6 ms longer.
- On the preview the guest is same-origin, so it shares celestiary's
  thread: the wait is Cesium's work done there anyway, plus the copy.  A
  subdomain (`cesium.celestiary.org`, the first plan) is the same *site*, and Chromium keeps
  a site's pages in one process, so it would be the same.  Cesium runs in
  parallel with celestiary only from another site.
- Even then the frame waited in the wrong place: celestiary posted the view
  and idled until the guest's frame landed, before drawing its own scene.
  It now waits only before `composite()` (Lockstep, above).  On SwiftShader
  that changes little (the wait 5.8 ms a frame before, 5.2 ms after, at 7.1
  to 7.2 frames a second): issuing the scene costs the CPU about half a
  millisecond, and SwiftShader's "GPU" is CPU threads competing with the
  guest.  What it buys is the real GPU drawing celestiary's scene during the
  wait, which needs the M2 with a guest on another site to see.
  `ThreeUi.guestWait` (frames held and ms waited) and `yarn
  cesium-guest-check`'s `waitMs` measure it.
- On 0.6.4 the shadow still draws (the same-page snapshot's
  `cesium.shadow.earth` has all 177 draws); 0.6.6 takes them out, on either
  page.
- Not the guest's: in both, the meter's CPU time is 18.6 to 20.2 ms on
  average, but 107 to 115 ms at the 95th percentile, about one frame in
  four.  That accounts for most of the mean interval and the 8 fps 5th
  percentile.

**On the M2 with the guest on a site of its own** (#310's preview, the
guest from `pablo-mayrgundter.github.io/cesium-portal/pr-preview/pr-310/`,
portal-netgl 0.6.6, the overlap; the same view, 2026-10-27):

| | Cross-site guest (#310) | Same-origin guest (#309) | Same page (#309) |
|---|---|---|---|
| Frames a second (mean; 5th percentile) | 28.1; 12.6 | 24.7; 7.4 | 27.8; 8.2 |
| Frame interval (mean; p95) | 35.6; 79 ms | 40.6; 135 ms | 36.0; 122 ms |
| Main-thread CPU, the frame's | 32.1 ms | 38.0 ms | 32.2 ms |
| `cesium.replay` CPU | 1.2 ms | 1.3 ms | 6.3 ms |
| Waiting for the guest (`other`) | 13.7 ms | 12.6 ms | 0.1 ms |
| `meter` CPU (mean; p95) | 11.6; 58 ms | 18.6; 115 ms | 20.2; 107 ms |

- The page's frame rate, and steadier: the slowest frames run at 12.6 fps,
  not 8.2, and the 95th percentile interval is 79 ms, not 122.  The meter's
  readback stalls halved, which fits the GPU catching up on celestiary's
  scene during the wait.
- Three things changed at once: the overlap, the guest's own site, and
  0.6.6 (the shadow no longer draws; the same-page baseline's shadow drew
  all 177 draws on the same GPU).  Production on 0.6.6, the same page, is
  the baseline that separates them (below).
- The wait, 13.7 ms, is the guest's own frame in its process plus the trip
  both ways.  `?perf=1`'s snapshot now splits it: `scene.cesiumGuests` has,
  per guest page, over its last 240 round trips (mean and p95), `tripMs`
  (the view posted to the guest's frame in), `toGuestMs` (the view's way
  in), `guestMs` (the view in to the frame's batch posted, by the guest's
  clock), `backMs` (the batch's way back, decoded and in), and `waitMs`
  (what the frames waited).  The guest's `cesium:status` carries the timing
  (`receivedAt` on the wall clock, `performance.timeOrigin + now`, which
  both pages share, and `renderMs`); `yarn cesium-guest-check` reports it
  as `split`.  Two processes' clocks agree to about a millisecond, so a way
  shorter than that can read a little under 0.  On SwiftShader, cross-site:
  a trip of 10.8 ms was 3.3 in, 7.6 the guest's frame, and −0.15 back (the
  batch, posted at the frame's end, is in by the time its frame-end is).
- **Packed batches (wire 3; portal-netgl 0.7.0, 2026-12-02).**  On the M2
  at 377 m over Australia a frame's batch, about 3,200 calls for 247 draws,
  cost 5.4 ms in the guest's `postMessage` (`postMs`) and 6.1 ms on the way
  back (`backMs`), out of a 27 ms trip: structured clone walking thousands
  of call objects on each side.  Wire 3 packs the batch into one buffer,
  transferred, with strings interned across frames (portal-netgl DESIGN.md,
  *Packed batches*): headless, cross-site, the guest's post fell from 3.7 to
  0.4 ms and the host's deserialisation from 2.4 to under 0.1.
  `GuestPages` asks for 3 (`?cesiumWire=2` holds it at 2, to compare); a
  guest page on 0.6 agrees on 2 by itself.  Not yet measured on the M2.
- **Split further (#312, #313; 2026-12-01).**  `cesiumMs` is the guest's
  frame from the view in to the day frame's `postRender`: Cesium's render,
  with the calls' recording (each call is encoded as Cesium makes it).
  `postMs` is the time in the frame-ends, the batch's `postMessage`, whose
  structured clone is synchronous in the sender.  `hostBusyMs` is the part
  of `backMs` the guest's frame, already posted, waited for this page to
  finish its own frame's work and go idle (`ThreeUi._heldAt`): a message
  can't be handled mid-task, so before that it isn't the way back's cost.
  Headless (SwiftShader, 5,700 km over Australia, the globe turning): the
  guest's 5 ms was 3.5 Cesium and 0.5 to 0.7 posting, `hostBusyMs` 0;
  SwiftShader's one GPU process makes both ways 60 ms there.  On the M2
  (the same view, the globe turned back and forth, `?perf=1`, 2026-12-01):

  | | fps | wait | guest (Cesium + post) | back | main thread CPU |
  |---|---|---|---|---|---|
  | page | 58.8 | none | none | none | 9.9 (Cesium's replay 3.0) |
  | iframe | 57.8 | 4.3 | 3.0 (1.8 + 0.7) | 0.8 | 10.2 (replay 0.5) |
  | iframe, its iframe visible | 56.3 | 5.2 | 3.4 (2.0 + 0.9) | 1.1 | 11.9 |
  | iframe, `cesiumWait=0` | 60.0 | 0 | 4.3 (2.6 + 1.0) | 3.9 | 9.2 |

  All four at the display's 60, and alike to the eye.  The iframe takes
  2.5 ms of Cesium's work off this page's thread; the trip, 5.3 ms, fits in
  the frame.  A visible iframe was no faster (a hidden cross-site frame's
  process isn't run slower), so the switch that tried it was dropped.
  #312's 9.9 ms and #313's 3.3 were the Grand Canyon's, low over terrain
  with tiles streaming; this view doesn't show them.

The baseline and the split, on the M2 (the same view, 2026-10-27, `?perf=1`;
production is the same page on 0.6.6, #310's preview the cross-site guest):

| | Same page, 0.6.6 (production) | Cross-site guest (#310) |
|---|---|---|
| Frames a second (mean; 5th percentile) | 33.0; 10.5 | 27.8; 12.6 |
| Frame interval (mean; p95) | 30.3; 95 ms | 36.0; 79 ms |
| Cesium's work on celestiary's thread (`cesium.replay` CPU) | 6.0 ms | 1.2 ms |
| Waiting for the guest (`other`) | 0.1 ms | 14.0 ms |
| `meter` CPU (mean; p95) | 15.6; 82 ms | 11.8; 55 ms |
| The shadow's draws | 0 | (no shadow) |

`scene.cesiumGuests` on the guest: a trip of 14.3 ms (p95 17.6) was 1.1 ms
in, 9.9 ms the guest's frame (p95 12.9) and 3.3 ms back; the frames waited
13.7 ms.

- 0.6.6 was the same page's big gain: 27.8 to 33.0 fps, with the shadow's
  177 draws gone from the GPU.
- Against that, the guest costs 5.7 ms a frame on the mean: 4.8 ms of
  Cesium's work leaves celestiary's thread, a 14 ms wait comes in, and the
  meter's stalls shrink by about 4 ms.  Its slowest frames are still faster
  (12.6 fps at the 5th percentile, not 10.5), by the meter.
- The overlap hides almost nothing: the wait is the whole trip less half a
  millisecond, because issuing celestiary's scene costs the CPU that much,
  and the camera's update (3.8 ms) comes before the view can be posted.
  Lockstep keeps the trip on the frame's critical path.
- The guest's frame takes 9.9 ms for what costs about 4.8 ms on the same
  page: Cesium's render, plus recording and encoding the batch, in another
  process.  The way back, 3.3 ms, is the batch's clone across processes and
  its decode.  Those two are what a faster lockstep would cut; a frame of
  lag would hide the trip whole, at the cost of Cesium's frame being a
  frame behind the camera.
- `?perf=sync` timed no GPU work here: its rows were the issue times, so
  `finish` didn't wait; `&barrier=read` is the way.

With `?perf=sync&barrier=read` (each pass's wall time with the GPU waited
on, so 20.8 fps, not 28; the same view and preview), the 48 ms frame:

| Pass | Wall ms, mean | |
|---|---|---|
| `other` (waiting for the guest) | 17.4 | the guest's frame and the trip |
| `clouds.volume` | 8.1 (p95 15) | the volumetric clouds: celestiary's heaviest pass |
| `cesium.replay` | 5.2 | the GPU drawing Cesium's 177 replayed draws |
| `update` | 4.0 | CPU |
| `atmosphere` | 2.6 | |
| `cesium` | 2.5 | |
| `overlay` | 1.7 | |
| `scene` | 1.5 | |
| everything else | 5.0 | each under 1.1 ms; `meter` 0.5 |

- The meter's stalls are gone when the GPU is waited on after every pass
  (0.5 ms), so in the unsynced snapshots they were the GPU's backlog
  arriving at the meter's readback, not the meter's own cost.
- Moving Cesium out moved its scene's CPU work off celestiary's thread, but
  not the replay's GPU work: 5 ms of celestiary's GPU frame is still
  Cesium's.  A guest that drew its own frame and handed over the pixels
  and depth instead of draws would take that too, at the cost of a copy
  across processes each frame; not planned.

**On a PR preview**, before the guest has a host of its own: celestiary's
build serves the guest page too, and `https://celestiary.org` is on the
list of guest origins, so a preview can load its own.  It's the same
origin, so the same process (not the cross-site case the check runs), but
the same wire, lockstep and ion (the token allows celestiary.org):
`https://celestiary.org/web/pr-preview/pr-<n>/?cesium=iframe&cesiumGuest=https://celestiary.org/web/pr-preview/pr-<n>/cesium-guest.html#<permalink>`.

## Phase 4: the rest

Built 2026-10-28, still behind `?cesium=iframe`.

**The night lights.**  On the page they're a second render of Earth's
widget: only the night layer, unlit, on black, which the host decodes
after the day frame (CESIUM.md, "Night lights").  From the guest page both
renders come in one drain, so each needs a target of its own.
- portal-netgl 0.6.8 ([portal#48](https://github.com/pablo-mayrgundter/portal/pull/48))
  tags a frame-end with a `part`, and the receiver calls `beforeFrame(end)`
  before each frame's calls replay, a re-run's too.  The replay asks for
  the screen's framebuffer at each bind, so `_replayConfig` returns
  the lights' target (`GuestPages.lightsTarget`) while the part is
  `'lights'`.
- The host asks for the lights (`lights` in the view) where they can show
  (`_lightsShow`, as on the page), once the guest says it has them (its
  status's `night`) and the receiver has called `beforeFrame` (0.6.8).
  Before an older receiver or guest nothing changes.
- The guest renders the lights after the day frame
  (`cesiumBody.renderNightLights`, the page's settings, shared), and ends
  it with `part: 'lights'`, even if it fails.  The view lands with that
  part.
- Before the drain, the host clears that target and copies the shell's
  stencil and the depth into it, as the page's lights render finds
  `_cesiumRT`.  After it, `_decodeLights` decodes it as the page's.

A PR preview's `?cesium=iframe` loads that PR's guest page by default, not
main's: its build sets `CESIUM_GUEST_PAGE` (`.github/workflows/pr-preview.yml`),
since a host and a guest of two commits differ in what they speak.  The
guest says its protocol in its status (`origins.js` `GUEST_VERSION`, 2 from
here); a host with an older guest says so in the console once, and goes on
without what the guest doesn't know.

The guest pages' code on the host (the iframes, the receivers, the views
and the waits, the lights' target, the messages and the timing) is
`js/scene/cesium/guestPages.js`, which CesiumLayers imports with its first
guest page: none of it is in the first load.

**A late frame that can't run again.**  When a view's frame is late,
the host draws the last one again (the receiver's re-run), but the
receiver never re-runs a frame that deleted a GL object, which frames
loading tiles do.  Such a frame drew nothing of Cesium's, and with the
body's own surface hidden the atmosphere pass drew sky there: white flashes
near Mars's surface on the M2 while its tiles streamed in.  Headless, with
every frame late (`cesiumWait=1`, Earth at 12 km), 118 of 503 frames were
blank.  So after a drain whose frame can't run again, `GuestPages` keeps
Cesium's target (colour and depth), and a frame that drains nothing draws
that copy: what a re-run would have.  None blank then (121 of 536 drew the
kept frame).  The surface still holds still while the guest is late; the
cure for that is reprojection (#314).

**The Moon and Mars** load from guest pages of their own: `_load` takes
the guest page for every body, so with `?cesium=iframe` celestiary's page
loads no Cesium at all.  The guest page already took any body (`?body=`).
They need ion, so they're untested here: check them on the preview.

**The landing height.**  `groundHeightAt` is synchronous, and a guest
page's tiles are in its own page.  `Scene.land` aims at the sphere when it
has no height, and asks `CesiumLayers.requestGroundHeight`, which posts
`cesium:height {id, lat, lng, radius}`; the guest answers with `terrainHeight` from the
tiles it has (as the page does), or the host gives up after a second.  If
the answer comes within half a second and the same landing is still under
way, the landing is aimed again over the terrain (`Scene._reaimLanding`);
later, the ground floor lifts the camera as it arrives, as with coarse
tiles on the page.

**New York.**  The city is drawn by Earth's Cesium through its external
renderers, and its calls are replayed into Cesium's NetGL recorder
(`newYorkGuest.js`), which the guest page has too.  So the guest page runs
it as the host's page does: the view carries the switch (`nyc`), the guest
loads, shows and frees the city by the view's range, and its state comes
back in the status for the layers control.  Its options go in the guest
page's URL (`nycGuest`, checked against the same list; `nycShadows`,
`nycLean`), and it has the same import map for three.js's dev build.  Each
of the city's calls is now recorded twice, by the city's context and by
Cesium's, and crosses to celestiary's process; its set-up is millions of
triangles, staged a chunk a frame.

**Checked** (`yarn cesium-guest-check`, headless Chromium on SwiftShader,
480×300, two sites, portal-netgl 0.6.8's build in place, 2026-10-28):
- `--view earth-night --gibs`: the camera on Earth's night side, Black
  Marble from GIBS.  The guest's frame is the page's within one level
  (2,378 of 115,680 pixels by 1), its lights part drawn.
- `earth-orbit` by day: 0 pixels differ, no lights asked for.
- `--nyc`: Lower Manhattan from 780 m (CHANGELOG's permalink).  The city
  loads on both sides (99 s on the page, 77 s from the guest page), with no
  replay or console error, and the two frames look the same; 5,001 pixels
  differ, by up to 33, in the city's own detail.  Its set-up crossed in 317
  batches, 247,254 items.  While it loads and draws, a round trip is 77 ms
  on average (p95 333; the view's way in 38, the guest's frame 37, back 2),
  84% of frames in step.

**Earth's sea ice** (built 2026-12-01; CESIUM.md, "Sea ice").  On the page
it's an imagery layer made from the sea ice node's map.  The guest page
draws the same layer from a map of its own:
- Each of Earth's views carries `seaIce: {day, on}`
  (`GuestPages._seaIceView`, in `postViews`): the day the host's map
  shows and the `W` setting.  Null for a body without sea ice; the day is
  null until the host's map has one.
- The guest page imports the sea ice's chunk the first time a view asks
  for ice (a day, and on), fetches that day's tiles from GIBS
  (`SeaIceMap.show`), and syncs the layer before it renders, as the page
  does (`cesium-guest/seaIce.js`, the page's `seaIceLayer.js`).
- The day, not the map: 41 KB of tiles from GIBS once a day, against the
  map's 820 KB across the wire.  The host's map has already found the day
  whole, so the guest's is the same picture; while the date runs or steps
  the host's map holds its day, so the guest's does too.  The guest's map
  fades in from its own first frame drawn.
- GIBS's credit is the host's own (`Planet.newSeaIceNode`): its map is of
  the same day and follows the same switch.
- `GUEST_VERSION` 6.  A guest page before it ignores the field and draws no
  ice; a host before it sends none, and the guest loads nothing.
- The guest page's build: the sea ice's chunk is 10 KB, and three.js, which
  it shares with the page's own code, moves out of `guest.js` into a chunk
  of its own (287.6 KB in two files where it was 286.6 KB in one).  The
  app's first load doesn't grow (`_seaIceView` is in the guest pages' chunk).

Checked headless (SwiftShader, 480×360, no ion, the clouds off, GIBS through
Node; 2026-12-01): 2026-04-15 15:00 UTC from 2.6 Earth radii over 62° N
60° W, the page's Cesium against the guest page's, each once its map and
layer were in (both on 2026-04-15).  Over the 10,373 pixels the ice changes,
no pixel differs by more than one level (mean 0.01), and none in the whole
frame; the luma over the ice is the same on both (median 144.6, 90th and
97th percentiles 195.7 and 205.6).  `W` off: the guest's layer at alpha 0,
its frame the page's with the ice off within one level, and 85 levels darker
over the ice on average than with it on; on again, the layer and GIBS's
credit back.

## Phase 2: late frames, corrected

Built 2026-10-28, behind `?cesium=iframe` (`?cesiumReproject=0` turns it
off), on portal-netgl 0.6.9 and 0.6.10 and a Cesium patch (RFC 0003,
[portal#49](https://github.com/pablo-mayrgundter/portal/issues/49)).
A late frame was drawn where its view had been while the host's
atmosphere and labels moved on; now it's composed for this frame's camera.

- **Any frame re-runs** (0.6.9, [portal#54](https://github.com/pablo-mayrgundter/portal/pull/54)):
  the receiver holds deletes back to the next drain with a new frame, so
  the copy kept for a frame that couldn't run again (phase 4) is needed
  only for a frame that reads back, which Cesium here doesn't.
- **What's corrected** (0.6.10, [portal#55](https://github.com/pablo-mayrgundter/portal/pull/55)):
  the guest page's frame-ends carry `cesiumFrameEnd(scene)`, the
  framebuffers Cesium draws its scene into (globe depth, the scene
  framebuffer) and the view and projection it drew with, for a frame with
  one frustum.  The receiver reprojects with `targets: 'named'`, so the
  draws into those targets get the correction, and Cesium's copies to the
  screen don't move.
- **The Cesium patch** (`celestiary/netgl-reproject`, CESIUM.md):
  Cesium's log depth reads `gl_Position` inside `main`, before the
  replay's wrapper multiplies it, so its log-depth vertex shaders apply
  `netgl_reproject` themselves, before `czm_vertexLogDepth`; the viewport
  quad declares it without applying it, which exempts the copies.  On its
  own Cesium it's the identity.
- **The correction** (`GuestPages._correction`): from the frame-end's view
  and projection to Cesium's view for this frame's camera
  (`CesiumLayers._ecefViewMatrix`, Cesium's `computeView` of the view
  `applyView` would set), with portal-netgl's `reprojection`.  None for a
  frame of the view posted this frame (on time: drawn exactly as it came),
  nor without the matrices (several frusta, an older guest page).
- **Its limit is float32.**  The shader applies C to `gl_Position`, and a
  camera move t scales C's columns for z and w by about t / (2 near):
  Cesium's near is 0.1 m low down, so a frame's lag of 100 m is 500, well
  under a pixel, but 100 km is 6 × 10^5, and garbage.  A correction with an
  entry over 10^4 is refused and the frame drawn as it came
  (`stats().refused`).  A turn where the camera is costs nothing of the
  kind.
- **The wait** is 30 ms (was 100) when the frame in hand could be corrected
  to the camera (`GuestPages._correctable`, asked at each post), and 100 ms
  when it couldn't (no view and projection, a move too large): such a frame
  is drawn where it was, and near the ground, where the camera moves
  kilometres a frame, that left the shell's edge uncovered, white.  A
  headless dive from 3.4 Mm with every frame at 30 ms: 5 of 16 late frames
  refused; at 100, none of 3.  `?cesiumWait` sets both (RFC 0003 §4.6; Q7
  asks to measure 0 against it).  `?cesiumWait=0` never waits (#314): each
  frame is drawn with the guest's last frame in, corrected to the camera,
  and the next view goes when that one is in, so the two pages run at
  their own rates (it read as the default before 2026-12-01).  The edges a
  corrected frame leaves uncovered (RFC 0003 §4.5) are drawn into it there
  since 2026-12-02 (overscan, below).
- **The day frame is kept while a view has night lights.**  A view's two
  parts are two frame-ends, which can land in two drains when the wait runs
  out between them, and a re-run of the second re-runs the lights alone:
  that frame drew no ground.  A drain with no day frame now draws the kept
  one (`afterDrain`), as phase 4 does for a frame that can't run again.
- **The view's size follows the canvas.**  `ThreeUi.onResize` never updated
  `width` and `height`, which size Cesium (`_viewOf`): after the dock's
  layout, a resize or the developer tools, Cesium drew at the first
  layout's aspect, stretched onto the canvas's, the body squashed under its
  atmosphere until a reload.  On the page too: production had it.  The
  correction lands in the canvas's projection now (`_ecefProjection`), not
  the frame's, since the copy stretches a frame drawn at the old size to the
  new one.
- **A late frame's distances decode by its own view's scale**
  ([#344](https://github.com/celestiary/web/issues/344)).  The atmosphere
  reads the guest's distances from its alpha, encoded with a scale that
  follows the camera's height (`distanceScale`, 40 km + 5 h).  A late
  frame was decoded with the scale of the view posted last, not the one it
  was drawn for, so low over the ground, where the height changes fast,
  the haze over it jumped: white flicker with the atmosphere on, none with
  it off.  `GuestPages` keeps each posted view's scale by its id
  (`_sent`, the last 64) and a day part's frame-end names the one it
  drained (`body.drainedView`); `_decodeInto` takes that
  (`_frameDistanceScale`).  The distances themselves need no moving: Cesium
  computes them from the scene's depth, which the corrected frame's log
  depth already puts at this frame's camera (moving them as well made the
  check below worse).  `yarn cesium-guest-check --dolly 0.95` (the camera
  moved straight down to 95% of its height, the guest held, the held frame
  composed there against the guest's own frame there): 3.28 decoded by the
  frame's scale, 3.81 by the posted view's, with about ±1 between runs.
  Not shown here: that it ends the flicker on a real GPU.  Gone with #392's
  phase 2: the host reads Cesium's own depth texture, whose distances need
  no scale, so `_sent`, `drainedView` and `_frameDistanceScale` went with
  the alpha's encoding.
- **The night lights' part** is `'emission'` (RFC 0002 §6.3's name) from
  `GUEST_VERSION` 3; the host takes `'lights'` too, from an older page.
- **Two frames in one drain replace, not blend.**  A drain replays every
  frame the guest sent since the last one, so a late frame and the next
  often land together.  The screen's clears are depth only and its draws
  are premultiplied-over (`_replayConfig`), so the second frame lay over
  the first: the ground's light doubled, and its alpha, the distances, with
  it.  Low over Australia with time running the ground came out 25%
  brighter for one frame after each late one, about one frame in five on
  SwiftShader (the user's flashes on an M2, `?cesium=iframe` only: the
  page's own Cesium drains one frame).  `GuestPages._onPart` (the
  receiver's `beforeFrame`) now clears a part's target of colour before a
  second day or lights part in one drain, with the replay's GL state put
  back (`_clearColor`).  Headless at that view, every frame's ground reads
  152 and its sky 139, as the page's layer, where it ranged 135 to 179.
- **A held frame finishes with its scene's pose.**  A frame waits for the
  guest's after its scene is drawn, and finishes in a later task (the
  guest's message, or the next animation frame).  A drag moves the camera
  in its `pointermove` handler (`dragControls.js`), which can run during
  that wait, so the rest of the frame (the composite's correction, the cloud
  shell, the atmosphere, the labels) drew for the new pose while the scene
  and an in-step guest frame were the old: rotating the globe quickly, the
  ground slid under the clouds and settled when the drag stopped, the same
  with `?cesiumReproject=0`, and never on the page's own Cesium, which
  holds no frame (the maintainer's M2 at 5,700 km over Australia).
  `ThreeUi._drawFrame` now puts the held pose back for the frame and the
  live one after (`guestWait.moved` counts them).  Headless, with the camera
  moved half a step during each hold, the shell drew 27 km off the scene's
  pose on every held frame; now 0, and Cesium's ground matches its in-step
  truth on all 31 frames.  The checks never moved the camera from an event,
  which is why they didn't see it.
- **Late frames, measured: the correction is exact; what jumps is the
  strip** (2026-12-02).  With `?cesiumWait=0` on the M2, at 377 m over
  Australia, rotating the camera: "the clouds and surface now jump and tear
  with each other", guest frames 47 to 83 ms late, nearly all corrected,
  1% uncorrectable.  A jump at each new guest frame looked like an inexact
  correction that each new frame snapped back.  `yarn cesium-guest-late`
  (`tools/cesium-guest/late.mjs`) measures it by Cesium's exact depth, read
  back from the depth texture the replay drew (`depthOf`), not by the full
  frame's colour, which can't tell a misplaced frame from other tiles: the
  `--pan` check's 3.53 at 12 km below was that, and the same turn by depth
  is 2 × 10⁻⁷.  Headless, 480 × 300, the ellipsoid and the Blue Marble (no
  ion), the tiles frozen; the guest held, its frame of pose A composed at
  B, against its own frame of B (median relative error of the depth over
  the middle 70%):

  | move from A to B | 377 m | 3 km | 12 km | as it came (377 m) |
  |---|---|---|---|---|
  | turn 0.5° / 2° / 5° / 10° | 2.5 × 10⁻⁷ | 5.8 × 10⁻⁷ | 2.1 × 10⁻⁷ | 0.0056 / 0.023 / 0.056 / 0.11 |
  | forward 10 m / 50 m | 1.7 × 10⁻⁶ / 9 × 10⁻⁶ | | | 0.0043 / 0.021 |
  | forward 200 m | 6.6 × 10⁻⁵ | 4.2 × 10⁻⁵ | 3.7 × 10⁻⁵ | 0.079 |
  | forward 1 km / 1.9 km | 5.5 × 10⁻⁴ / 1.4 × 10⁻³ | 4.7 × 10⁻⁴ / 1.6 × 10⁻³ | 1.2 × 10⁻⁴ / 3.5 × 10⁻⁴ | 0.30 / 0.45 |
  | right 50 m / 500 m; up 100 m | 4 × 10⁻⁸ / 2.5 × 10⁻⁶; 4.5 × 10⁻⁷ | | | 2.3 × 10⁻⁴; 0.21 |

  Read against the four ways it could have been inexact:
  - *A draw that escapes the correction* would leave some of the ground
    still on screen while the rest moves: the turns are exact to float32
    everywhere, and with a grid imagery layer over the ground (Cesium's
    `GridImageryProvider`, for edges a lateral error would show in) the
    corrected frame's colour matches the truth's to 0.001 of a level for
    turns of 2° to 10°.
  - *The wrong "before"* (the frame-end's view not the one drawn, a frame
    off, the turn with Earth below 30 km) would be an error the same size
    everywhere: there is none, and live (below) with the clock running.
  - *float32* grows with the move, as it should (a move t scales C's z and w
    columns by t / 2 near): 10⁻³ at 1.9 km, the largest move the 10⁴ limit
    lets through, is under a tenth of a pixel across the ground at 480 px
    (by the depth's gradient); a frame's lag low down moves the camera tens
    to hundreds of metres.
  - *The host*: live, with `?cesiumWait=0`, the clock running, the tiles
    streaming and the camera turned 2° and moved 20 m a frame, every frame,
    a new guest frame or the last one re-run, read back within 3 to 5 ×
    10⁻⁴ of the ellipsoid's own depth for that frame's camera (Cesium's
    tessellation: a still frame reads the same), and the whole composite
    (clouds, atmosphere and all) at 14 poses matched the same poses in step
    by a mean of 2.6 levels, falling under 0.5 as the volumetric clouds'
    history settled, with no pixel more than 16 apart and nothing that
    follows the new frames.  `body.lastView` (the exact depth's near and
    far) is always the frame drained, and with one view in flight a drain
    has one frame.

  What is left is what the correction can't do: Cesium culled its tiles to
  the field it drew, so a turn since leaves a strip at the leading edge
  with no ground in it, celestiary's own surface hidden there, the sky's
  haze and the clouds drawn over nothing, until the next guest frame fills
  it.  With tiles as small as ion's terrain gives low down (`--fine 0.1`:
  the ellipsoid's at the default reach so far past the field that a 10°
  turn uncovers nothing), the strip a turn uncovers, of the ground in view:
  5°, 1.1%; 10°, 10%; 20°, 40%.  A drag turns 0.29° a pixel
  (`dragControls.js`), so 300 px/s over a lag of 65 to 80 ms is 6 to 7°,
  and the strip opens and shuts with every guest frame.  Not seen on the M2
  itself; that it's what jumps there is the preview's to say.
- **Overscan when frames never wait** (`GuestPages.overscan`).  The guest's
  Cesium draws a field whose half-angles' tangents are 1.25 times the
  camera's (`_overscan`, on the posted view's `fov`), at the camera's detail
  (its screen-space error divided by the factor), so a few degrees past each
  edge are in the frame.  The frame is still composed at the camera's field:
  a late frame's correction maps into the camera's projection already
  (`_ecefProjection`), and a frame drawn on time, which wasn't corrected,
  now is (its move the identity: 2.3 × 10⁻⁷ from the frame drawn without
  overscan, by depth); one with nothing to correct it from (several
  frusta) or refused gets the field's scale alone (`_rescale`), exact for any
  frustum, where it was drawn as it came.  Headless with the fine tiles
  (`--fine 0.1`), the ground uncovered by a turn of 5° went from 374 pixels
  to 0, of 10° from 3,217 to 72, of 20° from 10,024 to 4,739; live
  (`--fine 0.3 --live 5`: 5° a frame, each frame a frame late on
  SwiftShader), the share of the ground uncovered from 0.7% a frame on
  average to 0.13%, the worst frame's from 2.9% to 1.1%, the depth's error
  unchanged (2 × 10⁻⁴, the tessellation's).  On by default with
  `?cesiumWait=0` only; `?cesiumOverscan=k` sets it (1 for none) with any
  wait; off without the correction.  It costs Cesium k² the tiles in view,
  1.56×, on its own page.  `?perf=1`'s guest stats carry it (`overscan`),
  and `kept`, the frames that drew a kept picture uncorrected (`afterDrain`:
  a frame that can't re-run, or night lights whose day part came in a drain
  before), which would jump as a stale frame does.
- **Zooming out and back: Cesium's near plane** (2026-12-02).  With
  `?cesiumWait=0` on the M2, turning at 377 m looked right, but zooming
  quickly out of the atmosphere and back, Cesium's ground and celestiary's
  clouds and atmosphere jumped apart; its counts over such a zoom: 3,547
  frames corrected, 41 uncorrectable, none refused (42 with overscan off),
  guest frames 59 ms late.  `yarn cesium-guest-late --zoom 300` measures it
  (`--view earth-zoom`, the M2's view): the camera dollied out through the
  app's wheel path, its height ×1.25 a frame, 377 m to 300 km and back in
  59 frames, and each frame's Cesium ground against the ellipsoid's at
  that frame's camera, where celestiary draws its clouds and atmosphere.
  Cesium's near plane was 0.1 m at every height (its log depth default;
  a coarse tile's bounds hold the camera, so nothing it draws raises it).
  A correction rebuilds each vertex from its clip coordinates, and a move t
  needs about t / (2 near) of them: past 10⁴ it's refused, at 0.1 m any
  move over 2 km, so from 2.2 km up every frame was refused and drawn where
  it had been, only its field rescaled.  And where something Cesium draws
  has no bounds, its frusta reach its camera's far plane (5 × 10⁸ m), over
  the near more than its 10⁹ for one frustum: several frusta, which can't
  be corrected at all.  The M2's counts (none refused, all uncorrectable)
  say its frames were that; headless they're that with an unbounded
  external renderer added (`--unbounded`).  Either way the frame was a
  stale picture under clouds drawn for the camera.  Now the guest's
  Cesium's near is a tenth of the camera's height over the highest ground
  in view (`GuestPages.nearShare`, `cesiumBody.js` `applyNear`, `groundTop`:
  the tiles' bounds, at most the body's `terrainTopM`), on by default
  (`?cesiumNear=s` sets the share, 0 for Cesium's own).  At first with
  `?cesiumWait=0` only; then in the default waiting mode too, at the
  maintainer's ask: a fast zoom or a shake outruns the wait there (30 ms for
  a frame that can be corrected, 100 for one that can't), its late frames
  were refused or of several frusta as well, and the atmosphere, drawn at
  the camera over Cesium's depth, flickered (seen on Earth's night side,
  where the split parts below added to it).  A frame on time is drawn as
  it came, and the near changes only its depth's encoding:
  `yarn cesium-guest-check` still finds no pixel different from the page's
  own Cesium.
  A tenth, not more: log depth discards what's nearer than the plane, and
  a frame composed for a camera come down since has its ground nearer.
  Headless (480 × 300, the ellipsoid and the Blue Marble, tiles streaming,
  guest frames 2 to 4 frames old, so drawn 1.6 to 2.4 times higher or
  lower; the clock running and paused alike):

  | 59 frames | stale (refused / several frusta) | frames > 5% off | ground off, climbing / descending | worst limb | depth's error (median) |
  |---|---|---|---|---|---|
  | before, overscan 1.25 | 47 refused | 21 | 2.7% / 15% | 28 px | 0.56 |
  | before, overscan 1 | 41 refused | 23 | 2.6% / 13% | 25 px | 0.49 |
  | before, `--unbounded` | 57 several | 21 | 2.8% / 15% | 28 px | (none to read) |
  | after, overscan 1.25 | 0 | 2 | 0.55% / 1.3% | 14 px | 2 × 10⁻⁴ |
  | after, overscan 1 | 0 | 9 | 0.49% / 11% | 42 px | 2 × 10⁻⁴ |
  | after, `--unbounded` | 2 (the first, at 377 m) | 2 | 0.55% / 1.3% | 14 px | 2 × 10⁻⁴ |

  (*Ground off*: the share of the frame where Cesium's ground and the
  ellipsoid's at the camera disagree; *limb*: the median over columns of the
  rows they disagree by; the depth's error, where Cesium's frame has ground,
  against the ellipsoid's, relative.)  Not the layer's hand-off: its fade is
  by time since it came on, and it stays on at every height.

  What's left is the strip again, at the frame's bottom: coming down with
  the camera's orientation held, the view spreads out from the point below
  the camera, out of view under a camera looking at the horizon, so a frame
  drawn higher never had the ground the new bottom edge shows.  Overscan
  1.25 covers a frame drawn up to about 1.6 times higher; past that (2 frames
  of 59 here, 14% and 20% of the ground, the bottom tenth of the frame), and
  with overscan off in 9.  Climbing, a few percent near the horizon, beyond
  the old frame's far plane.  Neither measured on the M2, where frames are
  older at a fast wheel and the strip wider.  A fix would draw past the
  bottom edge while the camera comes down: an off-centre frustum (Cesium's
  `PerspectiveFrustum` offsets; `_rescale` would need the offset), or the
  posted view's pose extrapolated by the lag, the correction taking up the
  difference.
- **A night view never waiting: the parts drain together** (portal-netgl
  0.7.1, GUEST_VERSION 8).  A view's day and lights parts are two
  frame-ends, the lights rendered between them, so with `?cesiumWait=0` a
  frame could drain the day part alone and the next the lights alone.  The
  receiver's last batch was then the lights part, and every frame until the
  next view's day part re-ran it over the kept day picture (`afterDrain`),
  composed for the pose of the drain that had it, not this frame's: the
  ground stood still on screen and jumped at each new day part.  The wait
  hid it (a held frame waits for the last part).  Now the day frame's
  frame-end says the lights follow (`continues`), and portal-netgl's
  receiver holds it until the lights' frame-end is in, then makes both
  pending together: a drain takes the view's two parts or neither, and a
  re-run re-runs both, each corrected to this frame's camera.  The hold is
  the receiver's, so it doesn't rely on the two crossing in one message
  (an `ImageBitmap` upload while tiles stream goes alone, between them).
  From such a guest page the day picture is kept only for a frame that
  can't run again; an older one's is kept while the view has lights, as
  before.  Not measured here (no night lights headless without GIBS
  through Node).
- **A hole round the point below: Cesium's own near plane** (2026-12-02).
  On the M2 over Earth's night side at 2,670 km, zooming in and out fast or
  shaking the camera opened a round hole in Cesium's ground for about ten
  frames at a time, centred under the camera, its edge faceted, with the
  cloud shell, the stars and the Sun's glare behind it; waiting or not
  (`?cesiumWait=0`), with `&cesiumNear=0` too, never on `?cesium=page`.
  Cesium fits its near plane each frame to the nearest of its commands'
  bounding volumes, and only clamps that fit up to `camera.frustum.near`, so
  #409's near share was a floor: from high up Cesium's own fit was far over
  it.  A late frame drawn higher and corrected to a camera that has come
  down since has ground nearer than that frame's near plane, and log depth
  discards it (`czm_writeLogDepth`: the corrected `w` against the frame's
  near, `czm_currentFrustum.x`): the ground round the nadir, the nearest,
  goes first, a disc whose edge is the near plane's cut through the tiles.
  `yarn cesium-guest-late --view earth-night-high --zoom 300` (the M2's
  view; `--zoom 300,4000,300` shakes, `--wait default` waits as the app
  does) records each shown frame's near (its frame-end's projection,
  p14 / (p10 − 1)), the ellipsoid's nearest ground along the camera's axis,
  and the ground nearer than the near plane and how much of it Cesium's frame
  lacks.  Headless (480 × 300, the ellipsoid and the Blue Marble, the clock
  paused, the tiles streaming), Cesium's near was 0.43 of the height at
  2,670 km (1,146 km), 0.36 at 4,000 km, 0.2 to 0.27 at 1,900 to 3,500 km,
  and the floor's tenth below about 1,600 km; and a frame lost its ground
  in exactly the frames where the camera's nearest ground came nearer than
  the shown frame's near, all of it there, since the camera looks straight
  down (the M2's wider frame keeps the ground past the near's distance at
  its edges: the disc).  Now Cesium's fit is capped at the same share
  (`scene.maximumNearDistance`, a Cesium patch, CESIUM.md; set by
  `cesiumBody.js` `applyNear` with the floor, so the guest's near is a tenth
  of the height over the highest ground, which keeps a corrected frame
  whole to a camera come down to a seventh of the height it was drawn at,
  NEAR_SHARE's comment).  The cap never lowers the near under the camera's,
  nor so far that the frame needs another frustum.  The page's own Cesium
  takes the cap too, without the floor (`CesiumLayers.pageNearCap`,
  `?cesiumNear=0` for none): its frames are never late, but with the guest's
  alone capped `yarn cesium-guest-check` (orbit) found 2 pixels differing,
  by up to 4, the depth's encoding changed under the atmosphere; with both,
  none again.  Before / after:

  | run (wait, rate a frame, views posted every n) | frames | oldest frame shown | Cesium's near over the height drawn at (max) | frames with ground nearer than it | frames that lost ground | worst share of the ground lost | depth's error (median) |
  |---|---|---|---|---|---|---|---|
  | dive to 300 km and back (0, ×1.3, 5) | 22 | 7 | 0.26 / 0.10 | 2 / 0 | 2 / 0 | 100% / 0 | 5.8 / 7.5 × 10⁻⁴ |
  | shake 300, 4,000, 300 km (0, ×1.3, 1) | 44 | 5 | 0.27 / 0.10 | 0 / 0 | 0 / 0 | 0 / 0 | 4.1 / 3.7 × 10⁻⁴ |
  | shake (0, ×1.3, 4) | 44 | 6 | 0.27 / 0.10 | 2 / 0 | 2 / 0 | 100% / 0 | 4.1 / 4.1 × 10⁻⁴ |
  | shake (waiting, ×1.3, 1) | 44 | 2 | 0.43 / 0.10 | 0 / 0 | 0 / 0 | 0 / 0 | 3.7 / 3.7 × 10⁻⁴ |
  | shake (waiting, ×1.3, 4) | 44 | 3 | 0.27 / 0.10 | 0 / 0 | 0 / 0 | 0 / 0 | 4.5 / 4.5 × 10⁻⁴ |
  | shake (waiting, ×1.5, 4) | 30 | 3 | 0.36 / 0.10 | 1 / 0 | 1 / 0 | 100% / 0 | 8.8 / 8.8 × 10⁻⁴ |
  | shake (waiting, ×1.6, 1) | 26 | 2 | 0.43 / 0.10 | 2 / 0 | 2 / 0 | 100% / 0 | 4.3 / 4.3 × 10⁻⁴ |

  (*Waiting*: the app's 30 and 100 ms.  The depth's error is Cesium's
  ground against the ellipsoid's where the frame has ground, the coarse
  tiles' tessellation, 3.7 × 10⁻⁴ at 2,000 km to 2.7 × 10⁻³ in a frame
  drawn at 553 km shown at 251 km: frame by frame the same before and
  after; the dive's median rose only by the two frames that now have
  ground.  Every frame corrected, none refused or of several frusta, before
  and after; four of the runs again on the final build, the same.)  The
  M2's view from #409 (`--view earth-zoom --zoom 300`) is unchanged: 0 of 70
  frames stale, 2 off by over 5%, the ground off 0.53% climbing and 1.3%
  descending, the worst limb 14 px, the depth's error 1.9 × 10⁻⁴.
  `yarn cesium-guest-check`: orbit, 0 pixels differ; 12 km, 128 by one
  level; the night view (`--view earth-night --gibs`, noisy, 2,448 to
  18,910 pixels on main) 8,245 and 14,317.  Headless, frames waiting lose ground only at a wheel faster
  than ×1.5 a frame, the guest's frames there being at most 3 frames old;
  on the M2 they're older under load.  What's left is climbing: a frame
  drawn low and shown from 3 to 4 times higher covers only the ground its
  own field held, so the ground round it is uncovered until the next frame
  (up to all of it, in the same frames before and after: 10 of 44 frames of
  the unwaiting shake lose over 1% this way).  A frame drawn with a wider
  field while the camera climbs would cover it.  Not checked: ion's terrain
  (its tiles' bounds rise with the mountains; the cap is under the highest
  ground's height, `groundTop`, all the same) and the M2 itself.


  Then a fiftieth, not a tenth (floor and cap, `NEAR_SHARE`, `PAGE_NEAR_CAP`):
  on the M2 never waiting, a hard enough zoom still opened the hole at a
  tenth, its frames older than headless.  A share s keeps a frame whole to a
  camera come down to about 0.7 s of its height, so a tenth to a seventh and
  a fiftieth to a 35th; a correction's largest entry grows as 1 / (2 s), 25 ×
  the heights' ratio at a fiftieth, far under the 1e4 refusal.  Headless,
  `--zoom 100,2670 --zoom-rate 1.6 --post-every 8` (frames up to 10 old, the
  camera 17 times lower than a frame was drawn): at a tenth 3 frames lost all
  their ground, at a fiftieth none; the depth's error where Cesium has ground
  was a median 2.7e-3 both ways (the coarse tiles' tessellation), at most
  7e-3 against 3e-3.
**Checked** (`yarn cesium-guest-check --pan 2`, headless, 480×300, two
sites): the camera turned 2° where it is, the guest held, its frame of
the view before composed at the turned one, against the guest's own frame
there (mean of each pixel's largest channel difference):
- from orbit (`earth-orbit`): corrected, 0 (no pixel differs); as it came,
  2.07, 4,804 pixels by more than 16 (the disc's limb and terminator where
  they were);
- at 12 km (`earth-12km`, the open ocean, little to see): corrected 3.53,
  as it came 5.01.  Not a residual of the correction: by depth
  (`yarn cesium-guest-late`, above) the same turn is 2 × 10⁻⁷; the colour
  of the whole frame counts the tiles chosen for another view and the
  edges.
The in-step frames still match the page's (0 pixels from orbit; at 12 km
within one level).  Not checked here: the Moon and Mars (ion), and how it
looks on a real GPU while tiles stream; the preview is where to look.

## Phases

0. **Measure on the same page, change nothing users see.**
   - Meter Cesium's stream as wire 2 would carry it (the recorder's slices
     into a counting transport, as `js/layer/wire.js` does).  Count calls,
     bytes and `ImageBitmap`s per settled frame, and per second while tiles
     stream, for Earth from orbit, Earth near the ground, the Moon, and New
     York.
   - Try `shadowDraws: false` on the same-page link (a pass-through in
     `makeNetGLCesiumGuest`, a portal patch release).  Keep it if frames
     match and nothing reads back.
1. **Earth in an iframe, behind a flag** (`?cesium=iframe`), on a local
   two-origin harness.  *Built (above); checked with `yarn
   cesium-guest-check` against the same-page layer.*
2. **Reprojection for Cesium** (B): the portal changes in its four points,
   with tests in portal and a pan-and-zoom check like netmap's.  *Built
   (above): portal-netgl 0.6.9 and 0.6.10, the Cesium patch, `--pan`.*
3. **Deploy:** the fork's Pages workflow, the domain, the token's allowed
   URLs, and `?cesium=iframe` on celestiary's preview.  Then `?perf=1` on
   the M2 against the same-page layer, at the views CESIUM.md's perf
   notes use.
4. **The rest:** the Moon and Mars, the night lights, then New York if
   phase 0's numbers allow.  Decide then whether the iframe becomes the
   default or stays an option.  *Built (above).*

## Other hosts: Bldrs Share

Bldrs Share embeds this page for its Earth layer, terrain and imagery
under a building or city model ([bldrs-ai/Share#2403](https://github.com/bldrs-ai/Share/issues/2403);
Share's `design/tracks/apps-t301/earth.md`), rather than run a guest of its
own: one Cesium guest, with the fork's patches, maintained here.  What it
needs beyond celestiary's use (2026-12-02, `GUEST_VERSION` 9):

- **Its hosts** (`tiles.js` `isBldrsHost`, `bldrsHostOrigin`): bldrs.ai,
  www.bldrs.ai, and Share's deploy previews, one origin per PR, by an
  anchored pattern.  Share's local development (`http://localhost:8080`) is
  `localhost:*`, already on celestiary's list, so it's celestiary's host
  there: it asks for `tiles=open` to draw what Share's anonymous users see.  In `tiles.js`, not `origins.js`, which celestiary's
  first load imports.
- **Its tiles** (`guestTiles`): OpenStreetMap's raster imagery in place of
  Earth's months (`createWidget`'s `baseLayer`, `osmBaseLayer`; no season to blend),
  since Share draws buildings, not the planet by month, up to OSM's zoom 19
  (`OSM_MAX_LEVEL`: past it OSM answers 400 with no CORS header, and Cesium's
  provider, unbounded, asked for 20 and up, an error a tile in the console).
  `tiles=open` (Share's signed-out users) asks for no ion at all; `tiles=ion`
  (signed-in) adds ion's terrain, and its world imagery as a plain layer near
  the ground (`requestIon` calls the guest's `addWorldImagery`), over the
  month's Blue Marble, not OSM's (`imagery: 'ion'`, 2026-12-08): Cesium asks
  every layer for its tiles, covered or not, so an OSM base under ion sent
  each signed-in view's tiles to OSM too, default-on traffic its policy
  forbids (Share's preview found it).  The base given, `createWidget` makes no
  season, so ion's imagery is drawn as itself, not blended into the month.
  Any host may ask for `tiles=open`.
- **Its own ion token**, `CESIUM_ION_TOKEN_BLDRS` (AGENTS.md, Secrets):
  a Bldrs host never gets celestiary's token, so Share's users are metered on
  Bldrs' ion account (the owner's call).
- **Its free tier**, `tiles=free` (`freeTiles.js`; `GUEST_VERSION` 10,
  2026-12-07), for Share's anonymous Earth layer, on by default: free for
  commercial production use, no key, no per-user cost.  Not `tiles=open`:
  OpenStreetMap's [tile usage policy](https://operations.osmfoundation.org/policies/tiles/)
  forbids an app's default-on traffic, so `open` stays for light use.  Any
  allowed host may ask for it (it costs no one anything), so Share's local
  development on `localhost` and the example hosts draw it too.  No ion (no token at all), and:
  - **Imagery:** the months' Blue Marble, as without ion (NASA, public
    domain; from `data=`), and over it, in the United States only, USGS The
    National Map's orthoimagery
    (`https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}`,
    y before x; Web Mercator, 256 px JPEG, CORS `*`; its `copyrightText`
    "USDA, USGS The National Map: Orthoimagery. Data refreshed June, 2024";
    a US government work, public domain, under the
    [USGS's terms](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map)).
    One imagery layer for each of 19 boxes round US territory (`US_REGIONS`:
    the contiguous states in a staircase, Alaska and the Aleutians west of
    180°, Hawaii, Puerto Rico and the US Virgin Islands), each layer's
    `rectangle` where it draws and asks, from imagery level 8 (globe level
    7, ~600 m a pixel, where the Blue Marble's ~5 km texels show) to 19, and
    never under 8, even as a failed tile's parent.  The service answers
    outside its data within the boxes (Canada and Mexico along the borders)
    with white tiles, which the layers draw transparent (`colorToAlpha`
    white, threshold 0.02), and the open sea with a 404, which falls back
    to the parent tile.
  - **Terrain:** [Mapterhorn](https://mapterhorn.com/)'s
    (`https://tiles.mapterhorn.com/{z}/{x}/{y}.webp`): Terrarium-encoded
    (height = R·256 + G + B/256 − 32768 m), 512 px lossless WebP, XYZ Web
    Mercator, zoom 0-12 everywhere (Copernicus DEM GLO-30) and to 17 where
    national lidar is, CORS `*`; its FAQ: "Our goal is that you can use
    Mapterhorn tiles for commercial and non-commercial purposes", no key.
    A `CustomHeightmapTerrainProvider` on the globe's own geographic tiling
    (so the poles past Mercator's 85° are covered, from its last row), each
    tile 129 × 129 samples bilinear from the Terrarium tiles under it, at
    the zoom a level under the globe tile's (less where Mercator
    stretches): four source pixels to a sample.  The tiles are decoded
    exactly (`createImageBitmap` with no colour conversion or
    premultiplying, an OffscreenCanvas's `getImageData`), 24 kept.  A 404 at
    zoom 12 or under is the sea, at 0 m; past it, or past 17, the tile is
    unavailable and Cesium upsamples its parent, and nothing under a 404 is
    asked for again.  No vertex normals: the globe is lit on the
    ellipsoid's normal (CESIUM.md, [Earth's lighting needs the
    terrain](../CESIUM.md#earths-lighting-needs-the-terrain)), its slopes'
    shading only the imagery's own.  AWS's Terrain Tiles
    (`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png`,
    256 px PNG, zoom 0-15) are the same encoding, the fallback if Mapterhorn
    goes; not wired.
  - **Credits**, on screen and as links, so they reach the host in
    `cesium:status` as `{text, href}`: "Blue Marble Next Generation: NASA
    Earth Observatory" → `https://visibleearth.nasa.gov/collection/1484/blue-marble`
    (the guest page's, for `free`; celestiary's own stays text), "USDA, USGS
    The National Map: Orthoimagery" →
    `https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map`
    (with its tiles drawn, so only while US imagery is in view), and "©
    Mapterhorn; Copernicus DEM GLO-30 and national sources" →
    `https://mapterhorn.com/attribution`.  Cesium's '•' between credits is
    no longer sent (credits.js).

  Checked headless (2026-12-07): a page routed as `https://bldrs.ai`
  embedding `cesium-guest.html?tiles=free&data=…` (the guest routed as
  celestiary.org from `docs/`), posting a view after each status until
  `tilesLoaded`, at 480×300, the tile hosts reached through the sandbox's
  proxy.  Over New York from 4 km: 214 USGS requests (196 distinct, levels
  9-14, every one 200) and 40 Mapterhorn tiles; `globe.getHeight` gave
  Central Park 34 m, Times Square 15 m, Todd Hill 89 m.  Over the Alps from
  20 km, looking at Mont Blanc: 22 Mapterhorn tiles, no USGS request,
  Mont Blanc 4,623 m (4,808 m: globe level 9, 129 samples a tile), the
  Aiguille du Midi 3,535 m, Chamonix 1,038 m, Lake Geneva 372 m.  From
  Detroit, Windsor's white tiles drawn transparent over the Blue Marble
  along the river.  The credits came as the three links above (USGS's only
  in the US views), with Cesium's logo and its *Data attribution* item.

Share drives the page as celestiary does: `cesium:view` with the camera in
ECEF from its own frame on Earth, `cesium:status` back, credits as data for
its own panel.  The check: a host on one local origin embedding
`cesium-guest.html?body=earth&tiles=open` from another reads the guest's
base layer as OpenStreetMap's with no season and no ion, and without
`tiles` as the months' Blue Marble, as before.

## The default

Since 2026-12-01 the guest page is the default (`guestOptions`): every
body's Cesium runs on one, the frames waited for as before (`cesiumWait=0`,
never waiting, stays an option: at 377 m with ion's terrain the guest never
settled with it, not understood yet, #314).  The measurements that decided
it, on the M2 (2026-12-01, `?perf=1`):
- at 5,700 km both ways run at the display's 60 fps, and look alike;
- at 377 m over Australia, ion's terrain streaming, the guest page is
  faster: 36.6 fps (5th percentile 15.1) against 28.4 (21.2) on the page,
  Cesium's work on celestiary's thread 1.8 ms a frame against 22.8.  The
  frame waits 13 ms for the guest's, less than the work it moves off.

`?cesium=page` puts Cesium back on celestiary's own page; `?cesium=iframe`,
the switch before, still works.  The tools that read Cesium's widget on the
page ask for it: `yarn parity`, the narrow-field script, the homepage's
cards (whose frames are the guest's, pixel for pixel) and
`yarn cesium-guest-check`'s same-page side.

**A body whose guest page fails** (its `cesium:error`, a failed import, or
no `netgl:ready` within `GUEST_READY_MS`, 45 s: the guest loads Cesium as
this page would) falls back to Cesium on this page (`GuestPages.fallBack`,
from `CesiumLayers._fail`), from the next frame, with a warning in the console; a failure
there is an error, as before.  Headless, with the guest's host refusing
every request: the fallback at 45 s, Earth's Cesium shown on the page at
62 s.

## Open questions

- Does New York move with Earth, or stay on the same page (which would
  keep the same-page Cesium for Earth while New York is on)?  It moved
  with it: with the guest page the default, the city is drawn by the guest
  page's Cesium (phase 4), and by the page's when the body falls back.
