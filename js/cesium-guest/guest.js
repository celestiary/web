import {latLngAltToBodyFixed} from '../coords.js'
import {setDataBaseUrl} from '../dataUrl.js'
import {hostOrigin} from '../layer/origins.js'
import {CESIUM_BODIES, bldrsIonToken, ionToken} from '../scene/cesium/bodies.js'
import {
  applyView, createWidget, renderNightLights, sampleGround, terrainHeight, tilesDrawable, tilesReady,
} from '../scene/cesium/cesiumBody.js'
import {bodyToEcef} from '../scene/cesium/frames.js'
import {monthlyBaseLayer} from '../scene/cesium/season.js'
import {newYorkOptions, newYorkRange, newYorkStatus} from '../scene/cesium/newYork.js'
import {creditsOf} from './credits.js'
import {depthTextureId} from './depth.js'
import {CESIUM_GUEST_HOSTS, GUEST_VERSION, dataBase} from './origins.js'
import {addFreeTiles, creditFreeBase} from './freeTiles.js'
import {addWorldImagery, bldrsHostOrigin, guestTiles, osmBaseLayer} from './tiles.js'
import {guestSeaIce} from './seaIce.js'


// The Cesium guest page (public/cesium-guest.html; design/CesiumGuest.md):
// one of celestiary's Cesium bodies, rendered by Cesium on a page of its
// own, which celestiary embeds as a cross-origin iframe and composites in
// place of its own body, as it does Cesium on its own page (CESIUM.md).
//
//   cesium-guest.html?body=earth[&month=1-12][&data=<celestiary's data base>]
//                    [&host=<origin>][&shadowDraws=1][&tiles=open|ion|free]
//
// Celestiary drives it: each `cesium:view` (cesiumBody.applyView's view, and
// its id) renders one frame, which goes to the host as portal-netgl's
// stream (wire 2 and a port, when the host offers them), its frame-end
// carrying the view's id and what a reprojecting host needs: the targets
// Cesium drew its scene into and the view and projection it drew with
// (portal-netgl 0.6.10's cesiumFrameEnd).  After each frame a `cesium:status` says its
// protocol (origins.js GUEST_VERSION), whether
// the tiles for that view are in, the terrain's height under the camera,
// the credits, when they change, whether it has night lights, and the
// frame's timing: when the view came in (wall clock) and how long the frame
// took.  A view with `lights` renders the night lights' frame too, after the
// day frame, its frame-end tagged `part: 'emission'` (portal-netgl 0.6.8's
// parts, RFC 0002 §6.3's name; 'lights' before GUEST_VERSION 3), which
// the host replays into a target of its own (CesiumLayers._drawNightLights).
// A `cesium:height {id, lat, lng, radius}` is answered with the terrain's height there
// (CesiumLayers.requestGroundHeight, for a landing).
//
// New York (Earth only; CESIUM.md "New York"): a view's `nyc` says whether
// the host's switch is on, and this page loads, draws and frees the city in
// its Cesium by the view's range, as the host's own page does
// (CesiumLayers._updateNewYork); its state goes back in the status.
// `nycGuest`, `nycShadows` and `nycLean` are the host's options
// (newYork.js newYorkOptions); `cesium:newYork {on: false}` frees it.
//
// Earth's sea ice: a view's `seaIce` is the day the host's map shows and
// whether it's shown, and this page fetches that day from GIBS and draws it
// as the host's own Cesium does (seaIce.js).
//
// The host's origin comes from location.ancestorOrigins, else the referrer,
// else `host`, and must be on the allow-list (origins.js); nothing is sent
// or taken otherwise.  `data` must be on it too.
//
// Cesium never reads its pixels back here (its inputs are off, the heights
// are CPU picks on loaded tiles), so its shadow context runs none of its
// draws: portal-netgl's `shadowDraws: false`.  `shadowDraws=1` puts them
// back, to compare.


const params = new URLSearchParams(location.search)
const name = params.get('body') ?? 'earth'
// celestiary's hosts, else Bldrs Share's (tiles.js).
const origin = hostOrigin({search: location.search, referrer: document.referrer, ancestors: location.ancestorOrigins},
    CESIUM_GUEST_HOSTS) ?? bldrsHostOrigin({referrer: document.referrer, ancestors: location.ancestorOrigins})
if (!origin || window.parent === window || !Object.hasOwn(CESIUM_BODIES, name)) {
  document.body.textContent = 'celestiary\'s Cesium guest: embed this page in celestiary (design/CesiumGuest.md).'
} else {
  start().catch((err) => console.error('[cesium guest] failed to start', err))
}


/** Load Cesium and the link, and serve the host's views. */
async function start() {
  const data = dataBase(params.get('data'))
  if (data) {
    setDataBaseUrl(data)
  }
  window.CESIUM_BASE_URL ??= new URL('cesium/', document.baseURI).href
  const [Cesium, netgl] = await Promise.all([
    import('cesium'),
    import('@pablo-mayrgundter/portal-netgl/core'),
  ])
  // Pinned to the host's one origin both ways.  The host's views come on
  // the window; the stream, and this page's own messages through
  // `core.transport`, go on the port once the host hands one over.
  const base = netgl.parentTransport({hostOrigins: [origin]})
  const guest = netgl.makeNetGLCesiumGuest({
    transport: base,
    webgl: {alpha: true},
    shadowDraws: params.get('shadowDraws') === '1',
  })
  const container = document.createElement('div')
  Object.assign(container.style, {position: 'fixed', left: '0', top: '0', width: '1px', height: '1px'})
  document.body.appendChild(container)
  const creditContainer = document.createElement('div')
  creditContainer.style.display = 'none'
  document.body.appendChild(creditContainer)

  const month = Number(params.get('month'))
  // What it draws and whose ion it spends, by its host (tiles.js
  // guestTiles): Bldrs Share's hosts get OpenStreetMap's imagery, or, when
  // they ask for ion, ion's on Bldrs' own token over the Blue Marble; `tiles=free`, the Blue Marble with
  // USGS's imagery in the US on Mapterhorn's terrain (freeTiles.js).
  const tiles = guestTiles(origin, location.search, {celestiary: ionToken(), bldrs: bldrsIonToken()})
  const free = tiles.imagery === 'free' && name === 'earth'
  // Bldrs' ion: ion's imagery over the month's Blue Marble, with no season to
  // blend it into (the base given, createWidget makes none), so requestIon
  // adds it plain, as over OpenStreetMap before (tiles.js guestTiles).
  const ionOverMonth = tiles.imagery === 'ion' && name === 'earth'
  if (free || ionOverMonth) {
    creditFreeBase(Cesium, CESIUM_BODIES.earth)
  }
  const monthOk = month >= 1 && month <= 12 ? month : new Date().getUTCMonth() + 1
  let viewId = null
  let failed = false
  let credits = ''
  const fail = (err) => {
    if (!failed) {
      failed = true
      console.error(`[cesium guest] ${name} failed`, err)
      guest.core?.transport.post({type: 'cesium:error', message: String(err?.message ?? err).slice(0, 300)})
    }
  }
  const body = createWidget(Cesium, name, {
    container,
    contextOptions: guest.contextOptions,
    creditContainer,
    month: monthOk,
    token: tiles.token,
    baseLayer: tiles.imagery === 'osm' ? osmBaseLayer(Cesium) :
      ionOverMonth ? monthlyBaseLayer(Cesium, CESIUM_BODIES.earth.monthlyImagery, monthOk) :
      undefined,
    onError: fail,
  })
  if (free) {
    addFreeTiles(body)
  }
  body.addIonImagery = addWorldImagery
  body.container = container
  // When its tiles first had no holes, were mostly at their level, and were
  // all in, logged once each with what was still loading: where the wait
  // goes on a real machine (#314; CESIUM.md, "When the layer comes on").
  const milestones = {}
  const noteLoad = (status) => {
    for (const key of ['noHoles', 'drawable', 'tilesLoaded']) {
      if (status[key] && !milestones[key]) {
        milestones[key] = true
        const surface = body.widget.scene.globe?._surface
        const queues = surface ? [surface._tileLoadQueueHigh.length, surface._tileLoadQueueMedium.length,
          surface._tileLoadQueueLow.length] : null
        const workers = detailWorkersOf(body.widget.scene.imageryLayers)
        console.info(`[cesium guest] ${name} ${key} ${(performance.now() / 1000).toFixed(1)} s into the guest page:`,
            JSON.stringify({frames: body.frames, queues, drawn: surface?._tilesToRender?.length,
              requests: body.Cesium.RequestScheduler.statistics.numberOfActiveRequestsEver,
              detail: workers && {made: workers.made, waiting: workers.pending.size}}))
      }
    }
  }
  const {core} = guest
  // The frame-end carries the view the frame was drawn for, and posts the
  // frame's batch: when, for the status's timing.
  let endedAt = null
  // The frame's time split (#312): from the view in to the day frame's
  // postRender (Cesium's render, the calls' recording with it), and the time
  // in the frame-ends (the batch's post: its structured clone).
  let frameT0 = null
  let cesiumMs = null
  let postMs = 0
  // The part being rendered: null for the day frame, 'emission' for the
  // night lights' frame.
  let part = null
  // Whether more of the view's parts follow this frame (the day frame of a
  // view with night lights): its frame-end says so (portal-netgl 0.7.1's
  // `continues`), and the host's receiver holds it until the lights' frame
  // is in, so a host that never waits drains the two together, not the day
  // frame in one drain and the lights alone in the next.
  let continues = false
  const endFrame = () => {
    const e0 = performance.now()
    if (cesiumMs === null && frameT0 !== null) {
      cesiumMs = e0 - frameT0
    }
    const end = {...netgl.cesiumFrameEnd(body.widget.scene)}
    if (Number.isFinite(viewId)) {
      end.viewId = viewId
    }
    if (part) {
      end.part = part
    }
    if (continues) {
      end.continues = true
    }
    core.endFrame(end)
    endedAt = performance.now()
    postMs += endedAt - e0
  }
  body.widget.scene.postRender.addEventListener(endFrame)

  // Earth's sea ice, on the host's day (seaIce.js).
  const seaIce = guestSeaIce()

  // New York, in this page's Cesium (Earth's): {status, city}, or null.
  const nycOptions = newYorkOptions(location.search)
  let nyc = null
  const freeNewYork = () => {
    const was = nyc
    nyc = null
    was?.city?.dispose()
  }
  const loadNewYork = async () => {
    const mine = {status: 'loading', city: null, step: 'import'}
    nyc = mine
    // Each step of the load, timed, in this page's console and the status.
    let stepAt = performance.now()
    const onStep = (step) => {
      console.info(`[cesium guest] New York: ${mine.step} took ${((performance.now() - stepAt) / 1000).toFixed(1)} s; ${step}`)
      mine.step = step
      stepAt = performance.now()
    }
    try {
      const {createNewYork} = await import('../scene/cesium/newYorkGuest.js')
      // No KHR_parallel_shader_compile for the city: with it, three polls
      // each program's compile on requestAnimationFrame, which this hidden
      // cross-origin iframe may never run (Brave on an M2: the city built,
      // and never compiled).
      const city = await createNewYork({
        Cesium, netgl, widget: body.widget,
        guestBase: nycOptions.guestBase, shadows: nycOptions.shadows, lean: nycOptions.lean,
        cesiumShadow: guest.core?.shadow, parallelCompile: false, onStep,
      })
      onStep('stage')
      if (nyc !== mine) {
        // Freed while it loaded.
        city.dispose()
        return
      }
      mine.city = city
      mine.status = 'ready'
    } catch (err) {
      console.warn('[cesium guest] New York failed to load; Earth carries on without it', err)
      if (nyc === mine) {
        mine.status = 'error'
      }
    }
  }
  const updateNewYork = (on, view) => {
    if (name !== 'earth') {
      return
    }
    const range = on ? newYorkRange(view.position, view.heightM) : 'free'
    if (!nyc) {
      if (range === 'show') {
        loadNewYork()
      }
    } else if (range === 'free') {
      freeNewYork()
    } else if (nyc.status === 'ready') {
      nyc.city.setShown(range === 'show')
      nyc.city.update()
    }
  }

  /**
   * One frame, for the host's view.
   *
   * @param {object} msg {viewId, view}
   */
  const render = (msg) => {
    if (failed) {
      return
    }
    // When the view came in, on the wall clock the host shares (its
    // timeOrigin and ours are the same clock), and how long the frame took
    // from there to its batch posted (the frame-end posts it, in render).
    const t0 = performance.now()
    const receivedAt = performance.timeOrigin + t0
    endedAt = null
    frameT0 = t0
    cesiumMs = null
    postMs = 0
    viewId = msg.viewId
    applyView(body, msg.view)
    seaIce.apply(body, msg.view.seaIce)
    updateNewYork(msg.nyc === true, msg.view)
    const lights = msg.lights === true && Boolean(body.night)
    continues = lights
    try {
      body.widget.resize()
      body.widget.render()
    } catch (err) {
      fail(err)
      return
    } finally {
      continues = false
    }
    body.frames++
    if (lights) {
      // The night lights' frame.  Its frame-end goes even if it fails, as
      // the host waits for it (and its receiver holds the day frame for
      // it); then the status says there are none.
      part = 'emission'
      endedAt = null
      // The city black, not hidden: its buildings hide the lights on the
      // ground under them (CesiumLayers._drawNightLights).
      const city = nyc?.city
      city?.setOccluding?.(true)
      try {
        renderNightLights(body, () => body.widget.render())
      } catch (err) {
        console.warn(`[cesium guest] ${name} night lights failed; drawing no lights`, err)
        body.night = null
      } finally {
        city?.setOccluding?.(false)
      }
      if (endedAt === null) {
        endFrame()
      }
      part = null
    }
    sampleGround(body, name, performance.now())
    const status = {
      type: 'cesium:status',
      viewId,
      tilesLoaded: tilesReady(body),
      // Showable before every tile is in (tilesDrawable).
      drawable: tilesDrawable(body),
      noHoles: tilesDrawable(body, Infinity),
      groundHeight: body.groundHeight ?? null,
      guest: GUEST_VERSION,
      night: Boolean(body.night),
      newYork: newYorkStatus(nyc),
      newYorkStep: nyc ? (nyc.status === 'ready' ? `stage, ${nyc.city?.stage?.chunks ?? 0} chunks left` : nyc.step) : null,
      timing: {receivedAt, renderMs: (endedAt ?? performance.now()) - t0, cesiumMs, postMs},
      // The depth texture the scene drew, by the recorder's id: the host
      // reads Cesium's exact depth from it (GuestPages.depthOf).
      depthTexture: depthTextureId(body.widget.scene, core),
    }
    const now = JSON.stringify(creditsOf(creditContainer))
    if (now !== credits) {
      credits = now
      status.credits = JSON.parse(now)
    }
    noteLoad(status)
    core.transport.post(status)
  }

  base.onMessage((msg) => {
    if (msg?.type === 'cesium:view' && msg.view) {
      render(msg)
    } else if (msg?.type === 'cesium:newYork' && msg.on === false) {
      freeNewYork()
    } else if (msg?.type === 'cesium:height' && [msg.id, msg.lat, msg.lng, msg.radius].every(Number.isFinite)) {
      // The terrain's height at a landing place (CesiumLayers.requestGroundHeight),
      // from the tiles loaded so far, as groundHeightAt on the host's page:
      // the place on celestiary's sphere, on the ellipsoid.
      const [x, y, z] = bodyToEcef(latLngAltToBodyFixed(msg.lat, msg.lng, 0, msg.radius))
      const carto = body.ellipsoid.cartesianToCartographic(new body.Cesium.Cartesian3(x, y, z))
      const height = carto ? terrainHeight(body, name, carto) : null
      core.transport.post({type: 'cesium:height', id: msg.id, height: Number.isFinite(height) ? height : null})
    }
  })
  // NetGL's handshake, which the host's receiver waits on and where the
  // wire is agreed; in place, so the door's anchor is nominal.
  core.announce({position: [0, 0, 0], normal: [0, 0, -1], up: [0, 1, 0], halfWidth: 1, halfHeight: 1})
  window.cesiumGuest = {name, origin, guest, body, seaIce}
}


/**
 * @param {object} layers Cesium's imagery layers
 * @returns {?object} ion's detail workers (detailImagery.js), once made
 */
function detailWorkersOf(layers) {
  for (let i = 0; i < (layers?.length ?? 0); i++) {
    const workers = layers.get(i).imageryProvider?.workers
    if (workers) {
      return workers
    }
  }
  return null
}
