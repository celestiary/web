# The Cesium guest page's host API

*The contract a host codes against to draw celestiary's Cesium guest page
in its own WebGL2 context, as celestiary does since 2026-12-01
([CesiumGuest.md](CesiumGuest.md), the design and its history).  Written
2026-12-02 for a host outside celestiary (bldrs-ai/Share, three.js with an
EffectComposer, painting on demand).  The types are
[`js/cesium-guest/protocol.d.ts`](../js/cesium-guest/protocol.d.ts); a
standalone three.js host is
[`examples/cesium-guest-host/`](../examples/cesium-guest-host/).*

The page is one Cesium globe (Earth; the Moon and Mars with the build's ion
token) on a site of its own.  A host embeds it as a hidden cross-origin
iframe, sends it a view per frame it wants, and replays the WebGL2 calls
Cesium made for that view into its own context with
[portal-netgl](https://github.com/pablo-mayrgundter/portal/tree/main/packages/portal-netgl)'s
receiver, where the globe lands in the host's canvas or render target.  No
pixels cross: the calls do, packed, and the host's GPU draws them.

What the page never does: draw on its own (a frame per view, nothing
between), take input, run a clock, or draw anything but the globe (no sky,
stars, Sun, Moon or atmosphere: those are the host's).

## Contents

- [Quick start](#quick-start)
- [The page and its URL](#the-page-and-its-url)
- [Origins](#origins)
- [The handshake and the wire](#the-handshake-and-the-wire)
- [`cesium:view`](#cesiumview), [the view](#the-view)
- [`cesium:status`](#cesiumstatus) and [credits](#credits)
- [`cesium:height`](#cesiumheight), [`cesium:newYork`](#cesiumnewyork), [`cesium:error`](#cesiumerror)
- [Frame-ends](#frame-ends), [late frames](#late-frames-corrected-to-the-camera)
- [Colour](#colour), [depth](#depth)
- [three.js round a replay](#threejs-round-a-replay), [in a post-processing chain](#in-a-post-processing-chain)
- [Render on demand](#render-on-demand)
- [Versions](#versions)
- [ion](#ion)
- [The example host](#the-example-host)
- [Sharp edges](#sharp-edges)

## Quick start

```js
import {iframeTransport, makeNetGLHostReceiver} from '@pablo-mayrgundter/portal-netgl/core'  // 0.7.1

const guest = new URL('https://pmy.party/cesium-portal/v10/cesium-guest.html')
guest.search = new URLSearchParams({body: 'earth', data: 'https://celestiary.org/', host: location.origin})
const iframe = Object.assign(document.createElement('iframe'), {src: guest.href})
Object.assign(iframe.style, {position: 'fixed', left: 0, top: 0, width: '800px', height: '500px',
  border: 0, visibility: 'hidden', pointerEvents: 'none', zIndex: -1})
document.body.append(iframe)

const receiver = makeNetGLHostReceiver({
  gl: renderer.getContext(),
  transport: iframeTransport(iframe, {origin: guest.origin}),
  replay: {screen: {blend: 'premultiplied-over', clear: 'depth-only'}},
  onReady: () => receiver.post({type: 'cesium:view', viewId: 1, view}),
  onControl: (msg) => { /* cesium:status, cesium:height, cesium:error */ },
})
receiver.onFrame(() => requestPaint())
// In the paint, where the globe goes:
renderer.resetState(); renderer.setRenderTarget(null)
receiver.drain()
renderer.resetState()
```

`view` is [below](#the-view); the module in
[`examples/cesium-guest-host/cesiumGuestHost.js`](../examples/cesium-guest-host/cesiumGuestHost.js)
does all of this for a three.js camera, with late frames corrected.

## The page and its URL

The hosted page:

| URL | What |
|---|---|
| `https://pmy.party/cesium-portal/v<N>/cesium-guest.html` | The latest build that speaks protocol N ([versions](#versions)).  Updated while celestiary's main is at N, then left as it is when main moves past N.  **Code against this one.** |
| `https://pmy.party/cesium-portal/cesium-guest.html` | main's latest, at whatever version main is.  What celestiary itself loads. |
| `https://pmy.party/cesium-portal/pr-preview/pr-<n>/cesium-guest.html` | A celestiary PR's own, removed when it closes. |

`.github/workflows/cesium-guest.yml` deploys all three from celestiary's CI.
`v<N>/` directories are never deleted (the root's deploy leaves them out of
its clean-up), so a host pinned to `v8/` keeps working when main goes to 9.
Beside each copy are `cesium-guest-protocol.d.ts` (this protocol's types, as
that build has them) and `example-host/` ([the example](#the-example-host)).
The first `v8/` is written by the first deploy from main after this API
merged.

The page's parameters (`CesiumGuestParams`), all strings in the query:

<!-- fields: CesiumGuestParams -->
| Parameter | Default | What |
|---|---|---|
| `body` | `earth` | `earth`, `moon` or `mars`.  The Moon and Mars are ion 3D tilesets: they need the build's ion token, which the hosted page has. |
| `month` | the current UTC month | 1-12: the month of Earth's first imagery (NASA's Blue Marble by month).  The views' `month` moves it after. |
| `data` | none | celestiary's data base, where the Blue Marble and the Moon's relief come from: **`https://celestiary.org/`**.  Taken only on an allowed host ([origins](#origins)).  Without it the page fetches them next to itself, where the hosted copies have none: Earth draws no imagery. |
| `tiles` | celestiary's | `open`: OpenStreetMap's imagery and no ion, for any host (credited "© OpenStreetMap contributors"); light use only, since OSM's tile policy forbids an app's default-on traffic.  `ion`: on a Bldrs Share host, Cesium ion on Bldrs' own token, never celestiary's (version 9): ion's terrain, and its imagery near the ground over the months' Blue Marble (`data` needed; over OpenStreetMap's until 2026-12-08), so no OpenStreetMap tiles at all.  `free` (version 10), for any allowed host (Bldrs Share's anonymous layer, its local development, the example hosts): no ion, no key and no OpenStreetMap, free for commercial use: the months' Blue Marble (`data` needed), USGS The National Map's orthoimagery over it in the US, and Mapterhorn's terrain, each credited as a link in `credits`.  Without `free` or `ion`, Bldrs Share's hosts draw OpenStreetMap's imagery, up to its zoom 19 ([CesiumGuest.md, other hosts](CesiumGuest.md#other-hosts-bldrs-share)). |
| `host` | none | The host's origin, used only when the browser gives the page neither `location.ancestorOrigins` (Chromium, WebKit) nor a referrer (Firefox).  An origin not on the allow-list is never taken. |
| `shadowDraws` | off | `1`: Cesium's shadow context runs its draws too, as well as recording them (a comparison only: twice the GPU work). |
| `nycGuest` | slop-newyork's site | celestiary only: another copy of Slop New York for the city ([CESIUM.md, New York](../CESIUM.md#new-york)). |
| `nycShadows` | off | celestiary only: `1` draws the city's sun shadows. |
| `nycLean` | on | celestiary only: `0` loads the city as it comes. |
| `detail` | none | Debugging: `raw` draws ion's detail imagery's own tiles. |
| `detailWorker` | on | Debugging: `0` makes the detail tiles on the main thread. |

## Origins

The page takes messages only from its host's origin and posts only to it
(portal-netgl's `parentTransport`, pinned), and fetches `data` only from an
allowed origin.  It finds the host's origin in `location.ancestorOrigins[0]`,
else the referrer's, else `?host=`, each only if it is on the allow-list,
`CESIUM_GUEST_HOSTS` in
[`js/cesium-guest/origins.js`](../js/cesium-guest/origins.js):
`https://celestiary.org`, `https://celestiary.github.io`,
`https://pablo-mayrgundter.github.io` (portal's demos and the example host),
`http://localhost:*` and `http://127.0.0.1:*`, plus whatever the build adds with the
`CESIUM_GUEST_HOSTS` environment variable (comma-separated).  **A new host is
added at build time** (a PR to that list, or the variable in the deploy's
build), never by a URL: a page embedded by an origin not on it shows a line
of text and posts nothing, and a host's receiver then never gets
`netgl:ready`.  `http://localhost:*` makes local development work against
the hosted page as is.

Bldrs Share's origins (`https://bldrs.ai`, `https://www.bldrs.ai`, and its
deploy previews by an anchored pattern) are hosts too, from version 9: they
are in `js/cesium-guest/tiles.js`, not that list, which celestiary's first
load imports ([CesiumGuest.md, other hosts](CesiumGuest.md#other-hosts-bldrs-share)).

The host pins its end to the page's origin (`iframeTransport(iframe,
{origin})`), which also lets the receiver hand the page a MessageChannel port.
Origin pinning isn't a sandbox: the page's GL calls run in the host's context,
so embed only a guest page you trust (portal-netgl's README, "Cross-origin
iframes").

## The handshake and the wire

portal-netgl's own, unchanged ([its README, Protocol](https://github.com/pablo-mayrgundter/portal/blob/main/packages/portal-netgl/README.md#protocol)):

- The page loads Cesium and makes the globe, then says `netgl:ready`
  (its anchor is nominal: the page draws in place, not through a door).
  That takes seconds: Cesium's code first.  The receiver's `onReady` is
  when to start posting views; posts before it may be lost.
- The receiver answers with the wire it reads: 3 on portal-netgl 0.7.x
  (`makeNetGLHostReceiver`'s default), a frame's calls as one packed,
  transferred ArrayBuffer, and a `MessageChannel` port (`receiver.wire`:
  `{version: 3, port: 'open'}`).  The page's own messages
  (`cesium:status`, `cesium:height`, `cesium:error`) come over the port
  too, to the receiver's `onControl`.
- The host's messages go by `receiver.post(msg)`.
- A receiver older than 0.7.1 ignores the frame-end's `continues`: use
  0.7.1 or later (the page is built with 0.7.1).

## `cesium:view`

Host → page: draw one frame of this view (`CesiumViewMessage`).

<!-- fields: CesiumViewMessage -->
| Field | | What |
|---|---|---|
| `type` | required | `'cesium:view'` |
| `viewId` | required | The host's id for the view, a number: echoed in the frame's frame-end and in the status after it. |
| `view` | required | [The view](#the-view). |
| `lights` | celestiary only | Draw Earth's night lights as a second part after the day frame (frame-end `part: 'emission'`), when the status's `night` is true.  A host that doesn't route parts (`beforeFrame`) leaves it out. |
| `nyc` | celestiary only | New York's switch: Earth's Cesium loads, draws and frees Slop New York by the camera's range. |

The page draws once per view, as it comes: keep **one view in flight**
(post the next when the last one's frame is in, `receiver.onFrame`).  Views
posted faster than the page draws queue up behind each other.

## The view

`CesiumView` ([`cesiumBody.js`](../js/scene/cesium/cesiumBody.js) `applyView`
reads it).  The camera is Cesium's, in the body's ECEF frame: metres from
the body's centre, x through 0° latitude and longitude, z through the north
pole (Earth: WGS84).

<!-- fields: CesiumView -->
| Field | | Units, frame | What |
|---|---|---|---|
| `position` | required | ECEF m | The camera. |
| `direction` | required | ECEF, unit | Where it looks. |
| `up` | required | ECEF, unit | Its up, at right angles to `direction`.  Cesium's right is their cross product. |
| `fov` | required | radians | Cesium's field of view across the **wider** side of the frame: `aspect > 1 ? 2·atan(tan(fovy/2)·aspect) : fovy`. |
| `size` | required | CSS px | `[width, height]` of the frame.  The page's Cesium draws at exactly this many pixels (its canvas's CSS size is its drawing buffer: Cesium ignores `devicePixelRatio`).  Send the drawing buffer's size for a sharp frame at the cost of Cesium's fill, or the CSS size and let the replay's viewport remap scale it. |
| `sunDirection` | required | ECEF, unit | The direction the Sun's light **travels**, from the Sun toward the body: minus the direction to the Sun. |
| `fovyRad` | required | radians | The vertical field of view: with `heightM`, when ion's detail imagery is asked for (an ion session, [ion](#ion)). |
| `heightM` | required | m | The camera's height over the ground: as `fovyRad`, and New York's range.  `|position|` minus the ellipsoid's radius along that ray is right. |
| `far` | optional | m | Cesium's far plane; default 5e8.  From farther than ~80 Earth radii send `|position| + 2.02 × the equatorial radius`, or the globe is clipped. |
| `detail` | optional | ≥ 1 | The screen-space error's scale: 1 is Cesium's (2 px for the globe, 8 for a tileset); 2 loads coarser tiles.  celestiary raises it for a field so narrow a pixel is under 1e-5 rad (#176). |
| `month` | optional | 1-12 | Earth's imagery's month; default the page's first (`?month=`). |
| `monthBlend` | optional | `{a, b, w}` | Two months the date falls between and b's share (0-1): each month's imagery is its middle's, and the globe crossfades.  Default `month` alone. |
| `nearShare` | optional | share | The near plane, as a share of the camera's height over the highest ground in view.  **0.02 if you correct late frames** ([below](#late-frames-corrected-to-the-camera)); leave it out for Cesium's own (0.1 m). |
| `nearCap` | optional | share | Caps Cesium's own fit of its near plane at this share, if not `nearShare`'s; celestiary's same-page Cesium only. |
| `earthshine` | celestiary only | `{level, direction}` | The Moon's night side, lit by Earth: Earth's light as a fraction of the Sun's (~1e-4) and Earth's direction in the Moon's ECEF frame. |
| `seaIce` | celestiary only | `{day, atlas?, on?}` | Earth's sea ice on the host's day (`'YYYY-MM-DD'`), which the page fetches from NASA GIBS itself; `on: false` hides it.  None without it. |

`far`, `detail` and `month` have defaults from the build after this API
merged; send them anyway if you may be embedding an older one.

A three.js camera's view, given the matrix from your world to ECEF metres
(a rotation, a translation and a uniform scale), is
[`cesiumGuestView.js`](../examples/cesium-guest-host/cesiumGuestView.js)
`viewOf`: the camera's world position through it, and its local −Z and +Y
as directions through it.

## `cesium:status`

Page → host, after each view's frame (`CesiumStatus`).  Status follows the
frame's batch, so when it comes in the frame is already in the receiver.

<!-- fields: CesiumStatus -->
| Field | What |
|---|---|
| `type` | `'cesium:status'` |
| `viewId` | The view it follows. |
| `tilesLoaded` | Every tile for this view is in.  **Until it is, keep posting views** (the same one is fine): the page loads tiles only as it draws ([render on demand](#render-on-demand)). |
| `drawable` | Showable: nothing in view is a hole and three quarters of what's drawn is at its level.  celestiary fades its layer in from here. |
| `noHoles` | Nothing in view is a hole (an earlier, coarser point to show it at). |
| `groundHeight` | The terrain's height under the camera, metres over the ellipsoid, when within 100 km of it (sampled at most every 200 ms); else null.  For keeping a camera above ground. |
| `guest` | The page's protocol, GUEST_VERSION ([versions](#versions)). |
| `night` | The body has night lights and their frame works (Earth). |
| `newYork` | celestiary only: the city's state, `'loading'`, `'ready'`, `'error'` or null. |
| `newYorkStep` | celestiary only: its load step. |
| `timing` | `{receivedAt, renderMs, cesiumMs, postMs}`: when the view came in (`performance.timeOrigin + performance.now()` on the page: the same clock as the host's in one browser) and how long its frame took, to its batch posted; Cesium's render with the recording; the batch's post. |
| `depthTexture` | The recorder's id of Cesium's depth texture for the frame ([depth](#depth)), or null. |
| `credits` | Only when they changed since the last status: the whole list ([credits](#credits)). |

## Credits

Cesium's credits (the Blue Marble's, ion's, Bing's when its imagery is
drawn) are data, never HTML (`CesiumCredit`, `credits.js`): draw them with
your own elements, and do draw them: ion's and Bing's terms ask for it.
Only Cesium's on-screen credits are sent (and since version 10 not its '•'
between them); its off-screen ones are in its *Data attribution* item.  With
`tiles=free` each source is an on-screen link: `{text: 'Blue Marble Next
Generation: NASA Earth Observatory', href:
'https://visibleearth.nasa.gov/collection/1484/blue-marble'}`, `{text: '©
Mapterhorn; Copernicus DEM GLO-30 and national sources', href:
'https://mapterhorn.com/attribution'}`, and, while US imagery is drawn,
`{text: 'USDA, USGS The National Map: Orthoimagery', href:
'https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map'}`.

<!-- fields: CesiumCredit -->
| Field | What |
|---|---|
| `text` | Plain text, trimmed, at most 300 characters. |
| `href` | An http(s) link (open it with `rel="noopener noreferrer"`). |
| `img` | An https or `data:image/` logo. |

At most 32.  An item has `text`, `img` or both.

## `cesium:height`

Host → page (`CesiumHeightRequest`): the terrain's height at a place, from
the tiles loaded so far.

<!-- fields: CesiumHeightRequest -->
| Field | What |
|---|---|
| `type` | `'cesium:height'` |
| `id` | The host's id for the request. |
| `lat` | Degrees, geocentric, on the host's sphere. |
| `lng` | Degrees, east-positive. |
| `radius` | The host's sphere's radius, metres: the place is taken on that sphere, and the height looked up where its ray from the centre meets the ellipsoid. |

Page → host (`CesiumHeightAnswer`):

<!-- fields: CesiumHeightAnswer -->
| Field | What |
|---|---|
| `type` | `'cesium:height'` |
| `id` | The request's. |
| `height` | Metres over the ellipsoid, or null where no tile is loaded there yet. |

## `cesium:newYork`

celestiary only (`CesiumNewYorkMessage`): `{type: 'cesium:newYork', on:
false}` frees Slop New York now.

<!-- fields: CesiumNewYorkMessage -->
| Field | What |
|---|---|
| `type` | `'cesium:newYork'` |
| `on` | `false` |

## `cesium:error`

Page → host (`CesiumError`): Cesium's render failed, or a load it can't do
without; the page draws nothing more.  celestiary falls back to Cesium on
its own page; another host shows its own globe, or nothing.

<!-- fields: CesiumError -->
| Field | What |
|---|---|
| `type` | `'cesium:error'` |
| `message` | At most 300 characters. |

## Frame-ends

Each frame's batch ends in portal-netgl's `netgl:frame-end`, which the
receiver hands to `onFrame` and `beforeFrame`; the page puts in it
(`CesiumGuestFrameEnd`, from portal-netgl's `cesiumFrameEnd(scene)`):

<!-- fields: CesiumGuestFrameEnd -->
| Field | What |
|---|---|
| `type` | `'netgl:frame-end'` |
| `viewId` | The view the frame was drawn for. |
| `part` | Absent for the day frame; `'emission'` for the night lights' (only with `lights`). |
| `continues` | On a day frame whose lights' part follows: the receiver holds it until that part is in, so a drain takes both or neither (portal-netgl 0.7.1). |
| `screenTargets` | The recorder ids of the framebuffers Cesium drew its scene into (its globe-depth and scene framebuffers), which it copies to the screen with full-screen quads. |
| `viewMatrix` | The view Cesium drew with: ECEF metres → eye metres, column-major.  Absent for a frame of several frusta. |
| `projectionMatrix` | The projection Cesium drew with, with its one frustum's near and far; absent for several frusta. |

A view's frame-ends: one, or with `lights` two (`continues`, then `part:
'emission'`).  `onFrame` fires for each; the view is done at the last.

## Late frames, corrected to the camera

A host that draws while the page's frame is still out (a host that never
waits, or a camera moving faster than the round trip) draws the last frame
again: `receiver.drain()` re-runs it when nothing new has come
(`receiver.canRerun`).  As it came, it's where the camera was.  With the
receiver's reprojection it's drawn where the camera is now:

```js
import {reprojection} from '@pablo-mayrgundter/portal-netgl/core'
makeNetGLHostReceiver({...,
  reproject: {
    targets: 'named',
    correction: (viewId, end) => end.viewMatrix && !onTime(viewId)
      ? reprojection(end, {viewMatrix: viewMatrixNow, projectionMatrix: projectionNow(end.projectionMatrix)})
      : null,
  },
})
```

- `viewMatrixNow` is the view matrix Cesium would have for the camera now:
  from the view you'd post, `[r, u, −d]` as rows and `−r·p, −u·p, d·p` as
  the translation, `d` and `u` normalised and `r = d × u`
  (`cesiumGuestView.js` `ecefViewMatrix`; the example's check finds it equal
  to the frame-end's to 2e-16 on a frame on time).
- `projectionNow` keeps the frame's near and far (its z row, `[10]`,
  `[11]`, `[14]`) and takes the camera's field and aspect now (`[0]`, `[5]`):
  after a resize the copy to the screen stretches the frame to the new size.
- Return null for a frame on time (its view is the camera's): it's then
  drawn exactly as it came.  Also null when an entry of the correction is
  over 1e4: float32 can't carry the move (from 0.1 m's near plane, a move of
  a few km), and the frame is better drawn where it was.
- Send `nearShare: 0.02` in the views: with Cesium's own 0.1 m near plane a
  move of a few km is past float32, and from high up its frame splits into
  several frusta, which can't be corrected at all (no matrices in the
  frame-end).  At a fiftieth a frame stays whole for a camera that came down
  to a 35th of its height (design/CesiumGuest.md, "A hole round the point
  below").
- `targets: 'named'` needs the page's Cesium patch (log depth and the
  screen copies; [CESIUM.md, patching Cesium](../CESIUM.md#patching-cesium)),
  which the hosted page has.

The correction is exact where Cesium drew: what a turn uncovers past the
frame's edge stays empty until the next frame (celestiary draws a field a
quarter wider when it never waits: widen `fov` and divide `detail` by the
same factor, and correct an on-time frame by the scale back).

## Colour

What the page draws, per pixel, premultiplied over transparent black:

- **Earth (a globe):** albedo × (0.05 + 0.95 × max(N·L, 0)), in linear
  light, **sRGB-encoded** into Cesium's 8-bit buffer (the imagery is decoded
  to linear before it's lit; our Cesium patch, `globe.imagerySrgb`).  The
  0.05 is the *albedo floor*, so the night side holds the albedo too.  No
  atmosphere, no sky, no water glint, no tone map.  Alpha is coverage.
- **The Moon and Mars (tilesets):** the same light **log-encoded**, 20
  stops: `v = 2^(((255·code − 1) / 254 − 1) · 20)`, 0 for a code under
  0.5/255 (`encoding.js`).  Mars's night floor (0.02) is kept, the Moon's
  night side is earthshine.

What celestiary does with it (`CesiumLayers._decodeInto`): sRGB-decodes it
to linear, takes the floor out, lights the albedo again through its own
atmosphere's transmittance and sky light, scales it by the body's exposure
into its HDR buffer, and writes Cesium's depth for its atmosphere pass.

What a simpler host can do:

- **Draw it as it comes** into an sRGB canvas: premultiplied over your
  background, it reads as a lit globe whose night side is a dim 5% of its
  day.  That's the example's canvas mode.
- **Into a linear buffer** (three's EffectComposer, postprocessing's, any
  half-float target): sRGB-decode it first, `rgb = eotf(rgb / a) · a`, or it
  comes out washed out after the chain's output encoding.  The example's
  pass mode does that; the two modes' frames match to 1 level of 255.
- To take the floor out: `lit = max(c − 0.05 · albedo, 0)`, with `albedo = c
  / (0.05 + 0.95 · max(N·L, 0))` from the pixel's normal on the sphere
  (celestiary's decode, `uKeepFloor`).

## Depth

The status's `depthTexture` is the recorder's id of the depth texture
Cesium's scene drew (a `DEPTH24_STENCIL8` texture, `.r` in a shader), which
the replay made in the host's context too: `receiver.replay.handleOf(id)` is
the `WebGLTexture` (portal-netgl 0.6.12).  Read it after a drain, in your own
pass; never delete or re-specify it.  It's a named screen target's, so a late
frame's is already corrected to the camera.

Cesium writes log depth: the distance along the view axis is

```
z_view = 2^(d · log2(far − near + 1)) − 1 + near
```

with `near` and `far` the frame's, from its frame-end's
`projectionMatrix` (column-major, `p[10] = −(f + n)/(f − n)`, `p[14] =
−2fn/(f − n)`): `near = p[14] / (p[10] − 1)`, `far = p[14] / (p[10] + 1)`.
Over the cosine of the pixel's ray off the axis it's the distance along the
ray, in metres.  None for a frame of several frusta (no projection in its
frame-end) or a page before version 7.  In three.js r176 or later,
`ExternalTexture` wraps the handle (`texture.sourceTexture = handle`).

## three.js round a replay

The replay sets GL state behind three's back, and three caches GL state.
Around every `receiver.drain()`:

1. `renderer.resetState()`: three's cache and the GL state agree, at
   defaults.
2. `renderer.setRenderTarget(target)` (or `null` for the canvas): three
   creates the target's framebuffer if it's new and binds it.  Clear what
   you want cleared now, with three.
3. Tell the replay where the guest's screen is: `replay.screenFramebuffer`
   (a function, asked at each of the guest's binds of its default
   framebuffer) returns `renderer.properties.get(target).__webglFramebuffer`,
   or null for the canvas; `replay.remapScreenViewport(x, y, w, h)` scales
   the guest's viewport from the view's `size` to the target's pixels.  (With
   `screenFramebuffer` set the replay also maps a `drawBuffers`/`readBuffer`
   of `BACK` to `COLOR_ATTACHMENT0`, which the canvas wouldn't take; Cesium
   never names `BACK`, so one function for both works.)
4. `receiver.drain()`, and **no three draws between 1 and 5**.
5. `renderer.resetState()` again, then `renderer.setRenderTarget(...)` to
   whatever three was drawing into: reset unbinds it.

What else celestiary does (`CesiumLayers.composite`, `GuestPages`):

- Its screen policy is `{stencil: {ref}, blend: 'premultiplied-over', clear:
  'depth-only'}`: the guest's screen draws pass a stencil test the host
  drew (its globe's shell), blend over, and its colour clears are dropped,
  its depth clears kept inside its viewport.  Without a stencil, `{blend:
  'premultiplied-over', clear: 'depth-only'}`.
- After the drain the target's depth holds **Cesium's log depth**, not
  three's: clear depth (`renderer.clearDepth()`) before three draws over it,
  or decode it into three's depth (celestiary's decode writes
  `gl_FragDepth`).
- **No multisampled target.**  three resolves a multisampled target after its
  own draws only: drain into one with `samples: 0` (or the canvas) and
  composite that.
- Copies between targets (`blitFramebuffer`) go between two
  `resetState()`s too (`_copy`, `_blitDepth`).
- A guest frame that read back can't re-run (`receiver.canRerun` false,
  `drain()` false with nothing new): ask for a frame, or keep a copy of the
  last picture (celestiary's `afterDrain`).

## In a post-processing chain

A replay can run as a pass between three's own, drawing into the chain's
buffer: [`cesiumGuestPass.js`](../examples/cesium-guest-host/cesiumGuestPass.js)
is one for three's `EffectComposer` (postprocessing's `Pass` has the same
shape: `render(renderer, inputBuffer, outputBuffer)`).  It drains into an
8-bit target of its own, cleared transparent, then draws that over the
chain's read buffer through the sRGB decode, `needsSwap = false`:

```js
composer.addPass(new RenderPass(sky, camera))
composer.addPass(new CesiumGuestPass(host))          // Earth over the sky
const front = new RenderPass(objects, camera)
front.clear = false
front.clearDepth = true                              // over Earth, no depth compositing
composer.addPass(front)
composer.addPass(new OutputPass())
```

Draining straight into the chain's buffer works too (`host.drain(readBuffer)`)
if it isn't multisampled, but its values are then sRGB-encoded in a linear
buffer.

## Render on demand

celestiary paints every animation frame in lockstep: it posts a view, draws
its own scene, waits up to 30 ms for the guest's frame, and draws it
(design/CesiumGuest.md, "Lockstep").  A host that paints only when asked:

- **Paint on a frame:** `receiver.onFrame` → request a paint.
- **One view in flight:** post the camera's view when none is out; when one
  is, remember that the camera moved, and post when its frame comes in.
- **A paint between frames** drains nothing new, and `drain()` re-runs the
  last frame, corrected to the camera if you reproject: so paint on camera
  moves too, at once, not only on frames.
- **The page draws only when asked.**  Tiles load, a new month's imagery
  fades in (half a second) and ion's detail fades in (1.5 s) only across
  frames, so a still camera's globe stays blurry unless you keep asking: post
  the view again after each status while `tilesLoaded` is false, and for
  about two seconds after it turns true.
- **A frame that can't re-run** (`drain()` false): post the view again.

The example's module does exactly this.  Its check, headless at 480×300 on
SwiftShader, two origins, canvas mode: 147 frames from load to the tiles in
and settled, then none posted in 2 s with the camera still; turning the
camera for 8 s, 481 frames in and 427 drains, 136 of them re-runs, 684
frames corrected to the camera and none refused.  The pass mode's frame
matches the canvas mode's to 1 level of 255.

## Versions

`GUEST_VERSION` in [`origins.js`](../js/cesium-guest/origins.js), in each
status's `guest`.  A page leaves out what it doesn't know, silently, so check
`guest` in the first status, and load `v<N>/` for the N you code against.

<!-- versions -->
| Version | Added | A host checks |
|---|---|---|
| 1 | The page: Earth, `cesium:view`, `cesium:status` (`tilesLoaded`, `groundHeight`, `credits`), #309 and #310. | |
| 2 | The night lights' part (`lights`, frame-end `part: 'lights'`), New York (`nyc`, `cesium:newYork`, `newYork`), `cesium:height`. | |
| 3 | The lights' part named `'emission'` (was `'lights'`); the frame-end's `screenTargets`, `viewMatrix` and `projectionMatrix`, for reprojection. | ≥ 3 to correct late frames. |
| 4 | A globe's frames sRGB-encoded linear light, its imagery decoded before it's lit (they were stored values, unencoded). | ≥ 4 for [colour](#colour) as written here. |
| 5 | A globe's albedo floor (0.05 for Earth). | ≥ 5: the floor is there to take out. |
| 6 | Earth's sea ice on the view's day (`view.seaIce`). | |
| 7 | `depthTexture` in the status, for the exact depth. | ≥ 7 for [depth](#depth). |
| 8 | The day frame's `continues` when the lights follow (portal-netgl 0.7.1). | ≥ 8 with `lights`. |
| 9 | Bldrs Share's origins as hosts (bldrs.ai, its deploy previews), and `tiles=open\|ion` (`tiles.js`). | ≥ 9 for `tiles`. |
| 10 | `tiles=free`, for any allowed host: the Blue Marble with USGS imagery in the US, on Mapterhorn terrain (`freeTiles.js`). | ≥ 10 for `tiles=free`. |

What a host should check: `status.guest >= ` the version it was written
for, once, and warn (the example's module warns under 8).  `v8/` stays 8.

## ion

The hosted page carries celestiary's Cesium ion token, baked in at build
time.  It is restricted by Referer, and the page's requests carry the page's
own Referer (`https://pablo-mayrgundter.github.io/`), so it works under any
host that embeds the page; **its use is billed to celestiary's ion account**:
Earth's World Terrain (by data), and its Bing imagery by *session*, one each
time a camera comes low enough for the detail imagery (`fovyRad`, `heightM`
and the frame's height decide; CESIUM.md, "Cesium ion sessions"), against a
monthly quota of 1000 that has run out once.  A host with heavy use should
bring its own token: `tiles=open` uses no ion, and Bldrs Share's hosts get
Bldrs' own token on `tiles=ion` (version 9; a build secret,
`CESIUM_ION_TOKEN_BLDRS`), billed to Bldrs' ion account, or no ion at all on
`tiles=free` (version 10: terrain and US imagery from free sources).  Without ion the page draws the Blue Marble on the ellipsoid.  The
page never echoes ion's error bodies (they repeat the token).

## The example host

[`examples/cesium-guest-host/`](../examples/cesium-guest-host/): three.js
and portal-netgl only.

- `cesiumGuestHost.js`: the reusable part (what a package would lift):
  `createCesiumGuestHost({renderer, guestUrl, data, onFrame, onCredits,
  onStatus, onError})` makes the iframe and the receiver (reprojection on,
  named targets), and returns `setCamera(camera, renderToEcef, {size,
  sunDirection, month, monthBlend})`, `drain(target)`, `depth()`, `ready`,
  `status`, `credits`, `stats` and `dispose()`.
- `cesiumGuestView.js`: the arithmetic, tested in bun: `viewOf`,
  `ecefViewMatrix`, `projectionFor`, `nearFarOf`, `subsolarDirection` (a
  low-precision Sun for a host with no ephemeris), `monthBlendOf`.
- `cesiumGuestPass.js`: the EffectComposer pass.
- `host.js` and `index.html`: the page.  Earth from the guest, a three.js
  knot in front of it (no depth compositing: three draws it after clearing
  depth), stars behind, credits bottom right, painted on demand
  (OrbitControls' `change`, the guest's frames).  `?mode=canvas` (default)
  drains into the canvas; `?mode=pass` runs the EffectComposer chain.
  `?guest=`, `?data=`, `?time=` (an ISO date, for the Sun and the month).
  Its import map takes three 0.187.0 from jsDelivr and portal-netgl's `core`
  from `vendor/`, bundled at build time: the package's dist imports its own
  files without extensions, which a browser can't load from a CDN as it is.

`yarn cesium-guest-example --build <dir>` writes it, deployable, and the
Cesium guest workflow deploys it beside each guest as `example-host/`.
**It runs only from an allowed host**: `https://pablo-mayrgundter.github.io`
is one (the maintainer's own site, where portal's demos are, among them a
host for this guest), so the deployed copy at
`https://pmy.party/cesium-portal/example-host/` runs.
There the host and the guest are one origin, so one process: the wire is the
same, but Cesium's work isn't off the host's main thread as it is for a host
on another site (celestiary.org, bldrs.ai).  Locally, `yarn cesium-guest-example` (after `CESIUM_ION_TOKEN=
yarn build`) serves the guest on `localhost` and the example on `127.0.0.1`,
two sites, runs both modes headless and fails if Earth isn't drawn, no
credits come, the host's view matrix is off Cesium's, a still repaint moves a
pixel, or no frame is corrected while the camera turns.

## Sharp edges

- **Allow-listed at build time.**  An origin not on `CESIUM_GUEST_HOSTS`
  gets a page that never says `netgl:ready`, and no error: time it out.
- **`data` is required** for Earth's imagery from the hosted page, and must
  be an allowed origin: `https://celestiary.org/`.
- **The page draws only when sent a view**, tiles included: a still camera
  must keep posting while `tilesLoaded` is false, and a little after.
- **One view in flight**; views queue otherwise, and the page falls behind.
- **sRGB-encoded frames**: right on an sRGB canvas, washed out in a linear
  buffer unless decoded; the night side isn't black (the albedo floor).
- **The target's depth is Cesium's log depth after a drain**: clear it, or
  decode it.
- **`resetState()` round each drain, and set your render target again
  after.**  No multisampled targets.
- **`fov` spans the wider side**, `sunDirection` is the light's travel
  direction, `size` is the guest's pixels (Cesium ignores
  `devicePixelRatio`).
- **The first frame is seconds away**: the page loads Cesium (several MB)
  before `netgl:ready`, then its first tiles.
- **ion is celestiary's account** on the hosted page: low views cost
  sessions there.
- **portal-netgl's dist doesn't load from a CDN as it is** (extensionless
  imports): bundle it.
- **Earth only without ion**; the Moon and Mars come log-encoded.
- **New York, the night lights, earthshine and sea ice** are celestiary's
  and may change without a version for other hosts.
