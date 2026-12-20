import {
  AddEquation,
  AlwaysDepth,
  AlwaysStencilFunc,
  Color,
  CustomBlending,
  DepthStencilFormat,
  DepthTexture,
  DoubleSide,
  ExternalTexture,
  Frustum,
  KeepStencilOp,
  LessEqualDepth,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PlaneGeometry,
  ReplaceStencilOp,
  Scene,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  UnsignedInt248Type,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  ZeroFactor,
} from 'three'
import {DISPLAY_GAIN, FADE_LAYER, toRad} from '../../shared.js'
import {bodyLayer} from '../../store/LayersSlice.js'
import {CESIUM_BODIES, ionToken, isCesiumBody} from './bodies.js'
import {
  bodyToEcef,
  cameraToEcefView,
  cesiumFov,
  ellipsoidCameraPosition,
  NIGHT_LIGHT_EDGE,
  nightInView,
  sunLightDirectionEcef,
} from './frames.js'
import {DEFAULT_GUEST_BASE, NEW_YORK_CREDITS, newYorkDrawn, newYorkOptions, newYorkRange, newYorkStatus} from './newYork.js'
import {groundInView, halfDiagonal, hiddenBehind, OCCLUDER_SCALE} from './visibility.js'
import {fovScale} from '../farPoint.js'
import {nightLightRadiance} from '../exposure.js'
import {HDR_MAX_VALUE, NEUTRAL_GLSL} from '../hdr.js'
import {detailScale} from './detail.js'
import {LOG_DECODE_GLSL, earthshineFraction} from './encoding.js'
import {GROUND_LIGHT_GLSL, newGroundLightUniforms, updateGroundLight} from '../atmos/groundLight.js'
import {
  DEFAULT_FAR,
  absoluteUrl,
  applyView,
  createWidget,
  renderNightLights,
  requestIon,
  sampleGround,
  terrainHeight,
  tilesDrawable,
  tilesReady,
} from './cesiumBody.js'
import {updateSeason} from './season.js'
import {latLngAltToBodyFixed} from '../../coords.js'
import {perf} from '../../perf/perf.js'
import {dataUrl} from '../../dataUrl.js'
import {sanitizeCredits} from '../../cesium-guest/credits.js'
import {pageDepth} from '../../cesium-guest/depth.js'
import {addCredit, removeCredit} from '../../credits.js'
import {creditGibs} from '../gibs.js'
import {monthBlendOfJulianDay, monthOfJulianDay} from '../monthly.js'
import {GUEST_VERSION, guestOptions} from '../../cesium-guest/origins.js'
import {SCREEN_STEP, sceneOfScreen} from '../screen.js'


export {tilesReady}


/**
 * Cesium rendering of Earth, the Moon and Mars.  See CESIUM.md.
 *
 * Per frame, ThreeUi calls:
 *   beforeRender()  pick the active bodies (every Cesium body in range, on
 *                   screen and set to its Cesium layer, not only the
 *                   target); hide/show celestiary's surfaces
 *   composite()     after the scene renders into _sceneRT, per active body,
 *                   far to near: stencil the body's silhouette, render
 *                   Cesium synchronously into _cesiumRT through a same-page
 *                   NetGL link, and composite that into _sceneRT in its
 *                   units (HDR.md)
 *   atmosphereShare(node)  how much of the body's atmosphere Cesium
 *                   draws, so the atmosphere post-pass fades out and stands
 *                   down
 *
 * Cesium and portal-netgl are dynamically imported the first time a Cesium
 * body is targeted or comes into view.
 */
export default class CesiumLayers {
  /** @param {object} ui ThreeUi */
  constructor(ui) {
    this.ui = ui
    // Per body name: {status: 'loading'|'ready'|'error', ...}
    this.bodies = {}
    // This frame's active bodies, far to near: [{name, node}]
    this.active = []
    // In range and loaded, but Cesium's tiles for the view aren't in yet:
    // rendered unseen so they stream, while celestiary's surface still
    // shows.  [{name, node}]
    this.warming = []
    // The target whose Cesium bodies were last preloaded.
    this._preloadedFor = null
    // This frame's time, for the crossfades (performance.now, ms).
    this._now = 0
    // Whether the scene's lights have joined FADE_LAYER.
    this._lightsInFadeLayer = false
    this._activeKey = ''
    // Celestiary objects hidden while a Cesium layer shows: Map<Object3D, wasVisible>
    this.hidden = new Map()
    this.credits = null
    // While the homepage shows (Celestiary._homeCost): no body is wanted,
    // so celestiary draws its own and nothing of Cesium loads.
    this.suspended = false
    // Celestiary's simulation clock (Time), for monthly imagery; set by
    // Celestiary.  Without it, today's month.
    this.time = null
    // Slop New York at Manhattan, drawn by Earth's Cesium layer: the switch
    // (the store's newYorkOn, from the layers control, the permalink's
    // `layers:nyc` or ?nyc=1; newYork.js), and the city once loaded
    // ({status: 'loading'|'ready'|'error', city}; _updateNewYork).
    this.newYork = newYorkOptions(typeof location === 'undefined' ? '' : location.search)
    this._newYork = null
    // Cesium's draws run only in the replay, not on its shadow too: nothing
    // here reads Cesium's pixels (heights are CPU picks on loaded tiles, its
    // inputs are off), so the shadow needs its state, not its frame.
    // ?cesiumShadowDraws=1 draws on the shadow as before, to compare.
    this.shadowDraws = typeof location !== 'undefined' &&
      new URLSearchParams(location.search).get('cesiumShadowDraws') === '1'
    // Cesium on a page of its own, on another origin, as a NetGL guest, by
    // default (design/CesiumGuest.md); ?cesium=page for this page, and a
    // body falls back to it when its guest page fails (GuestPages.fallBack).
    // ?cesiumGuest=<url> picks the page.  Null for Cesium on this page, and
    // with no page at all (tests).
    const search = typeof location === 'undefined' ? '' : location.search
    this.guestPage = typeof location === 'undefined' ? null : guestOptions(search)
    // How long a frame waits for a guest's frame of its view before it's
    // drawn with the last one in (awaitingGuests).  Short when a late frame
    // can be corrected to the camera, as long as before the correction when
    // it can't (GuestPages.postViews).
    // ?cesiumWait sets both, when the guest pages load (GuestPages).
    this.guestWaitMs = GUEST_WAIT_MS
    this.guestWaitUncorrectedMs = GUEST_WAIT_UNCORRECTED_MS
    // A late frame from a guest page is composed for this frame's camera
    // (portal-netgl's host reprojection, named targets: GuestPages);
    // ?cesiumReproject=0 draws it as it was, to compare.
    this.guestReproject = new URLSearchParams(search).get('cesiumReproject') !== '0'
    // The share of the height over the highest ground that the page's own
    // Cesium's near plane is capped at (cesiumBody.js applyNear), as a guest
    // page's is (GuestPages.nearShare's default): ?cesiumNear=0 for none.
    this.pageNearCap = new URLSearchParams(search).get('cesiumNear') === '0' ? 0 : PAGE_NEAR_CAP
    // The guest pages' (GuestPages, loaded with the first): null without.
    this.guests = null
    // ?nyc=1 is put in the store on the first frame with one (it isn't set
    // yet when ThreeUi makes this): _syncNewYork.
    this._newYorkFromUrl = this.newYork.enabled
    // The city's range from Earth's camera, last frame (newYorkRange), null
    // while Earth's layer isn't drawn.
    this._newYorkRange = null

    this.shellScene = new Scene()
    this.shell = new Mesh(new SphereGeometry(1, 128, 96), new MeshBasicMaterial({
      // Inside the atmosphere shell only back faces are in view, and they
      // must still stencil the whole screen.
      side: DoubleSide,
      colorWrite: false,
      depthWrite: false,
      depthTest: true,
      stencilWrite: true,
      stencilRef: STENCIL_REF,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
      stencilFail: KeepStencilOp,
      stencilZFail: KeepStencilOp,
    }))
    this.shell.matrixAutoUpdate = false
    this.shell.frustumCulled = false
    this.shellScene.add(this.shell)

    // Depth of each Cesium body's ground sphere, for celestiary's
    // atmosphere pass (see _writeGroundDepths).  Tessellated as
    // celestiary's own planet mesh (Planet.js, 512 × 256): the pass hazes a
    // surface for its distance, and at 128 × 96 the faces sagged up to 2 km
    // inside the sphere, which from 37 km read 7% farther than celestiary's
    // own ground and hazed Cesium's Earth half again as much.
    this.groundScene = new Scene()
    this.ground = new Mesh(new SphereGeometry(1, 512, 256), new MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
      depthFunc: LessEqualDepth,
    }))
    this.ground.matrixAutoUpdate = false
    this.ground.frustumCulled = false
    this.groundScene.add(this.ground)
    this._shellScale = new Matrix4()
    this._camPos = new Vector3()
    this._bodyPos = new Vector3()
    this._viewDir = new Vector3()
    // The body whose credits show (_showCredits); undefined until the first.
    this._credited = undefined
    this._occluderPos = new Vector3()
    this._sunPos = new Vector3()
    this._earthPos = new Vector3()
    this._moonPos = new Vector3()
    this._toSun = new Vector3()
    this._toMoon = new Vector3()
    this._frustum = new Frustum()
    this._sphere = new Sphere()
    this._viewProj = new Matrix4()
    // Where Cesium's frames draw (see composite), and the pass that brings
    // each into _sceneRT.
    this._cesiumRT = null
    this.decodeScene = new Scene()
    this.decodeCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.decode = new Mesh(new PlaneGeometry(2, 2), newDecodeMaterial())
    this.decode.frustumCulled = false
    this.decodeScene.add(this.decode)
    // The night lights' pass (_drawNightLights): added on top of the decode.
    this.lightsScene = new Scene()
    this.lights = new Mesh(new PlaneGeometry(2, 2), newLightsMaterial())
    this.lights.frustumCulled = false
    this.lightsScene.add(this.lights)
    this._lightsCenter = new Vector3()
    this._lightsSun = new Vector3()
    this._clearColor = new Color()
  }


  /**
   * Choose this frame's active bodies, and publish the target, if it's a
   * Cesium-capable body in range, for the layers control.
   *
   * @param {object} target targets.obj — the selected body's rotating node
   */
  beforeRender(target) {
    const near = this._nearBody(target)
    const store = this.ui.useStore?.getState()
    if (store?.setLayerBody && store.layerBody !== near) {
      store.setLayerBody(near)
    }
    this._now = performance.now()
    // ?perf=1's "Cesium layer" toggle off: no body is wanted, so
    // celestiary's own draw.
    const wanted = (name) => perf.runs('cesium') && this._wanted(name)
    this._preload(target, wanted)
    this._syncNewYork(store)
    if (this._newYork && !(wanted('earth') && this.bodies.earth?.status === 'ready' && this.newYork.enabled)) {
      this._freeNewYork()
    }
    const active = []
    const warming = []
    for (const name of Object.keys(CESIUM_BODIES)) {
      const node = this.ui.sceneManager?.objects?.[name]
      if (!node || !wanted(name)) {
        continue
      }
      const distance = this._visibleAt(name, node)
      if (distance === null) {
        continue
      }
      if (!this.bodies[name]) {
        this._load(name)
      }
      const body = this.bodies[name]
      if (body.status !== 'ready') {
        continue
      }
      // Swap celestiary's surface for Cesium's only once nothing in view is
      // a hole (tilesDrawable; CESIUM.md): before, the body is empty, or only
      // its atmosphere.  Then crossfade (fadeOf); the rest sharpens in place.
      if (!body.shown && (body.remote ? body.frames > 0 && body.drawable : tilesDrawable(body, Infinity))) {
        body.shown = true
        body.fadeStart = this._now
      }
      if (body.shown) {
        active.push({name, node, distance})
      } else {
        warming.push({name, node, distance})
      }
    }
    this.warming = warming
    active.sort((a, b) => b.distance - a.distance)
    const key = active.map((a) => a.name).join()
    if (key !== this._activeKey) {
      this._restore()
      this.active = active
      this._activeKey = key
    } else {
      this.active = active
    }
    this._publishNewYork(store)
    // The credits follow the ground in view: none while it's only sky.
    this._showCredits()
    this._creditNewYork()
    this._creditNightLights()
    for (const {node} of active) {
      this._hideSurface(node)
    }
    this._postGuestViews([...warming, ...active])
  }


  /**
   * Send this frame's view to each body drawn by a guest page
   * (GuestPages.postViews).
   *
   * @param {Array<{name: string, node: object}>} drawn This frame's active and warming bodies
   */
  _postGuestViews(drawn) {
    this.guests?.postViews(drawn)
  }


  /**
   * @returns {boolean} Whether this frame waits for a guest page's frame of
   *   its view (ThreeUi.renderLoop; GuestPages.awaiting)
   */
  awaitingGuests() {
    return this.guests?.awaiting() ?? false
  }


  /**
   * Note how long a frame waited for its guests' (ThreeUi._drawFrame).
   *
   * @param {number} ms
   */
  noteWait(ms) {
    this.guests?.noteWait(ms)
  }


  /**
   * @returns {Array<object>} The guest pages' timing for ?perf=1's snapshot
   *   (perf.js; GuestPages.stats); empty with none
   */
  guestStats() {
    return this.guests?.stats() ?? []
  }


  /**
   * The terrain's height at a place from a guest page, which gives it by
   * message (GuestPages.requestGroundHeight; Scene._reaimLanding).
   *
   * @param {object} node A body's rotating node
   * @param {number} lat Degrees
   * @param {number} lng Degrees, east-positive
   * @returns {Promise<number|null>} Null where no active body is on one
   */
  requestGroundHeight(node, lat, lng) {
    return this.guests?.requestGroundHeight(node, lat, lng) ?? Promise.resolve(null)
  }


  /**
   * Composite the active bodies' Cesium renderings into _sceneRT, which
   * holds celestiary's colour and depth for this frame.
   *
   * Each Cesium frame draws into _cesiumRT, cleared to transparent black,
   * not straight into _sceneRT: Cesium's colour reaches celestiary through
   * its own 8-bit buffers, so it comes encoded, and a pass decodes it into
   * _sceneRT's units (bodyGain; HDR.md).  _cesiumRT gets celestiary's depth
   * first, for the stencil shell's depth test (a body behind the Moon is
   * covered by it); Cesium's frame then clears that copy, and _sceneRT's
   * own depth stays celestiary's, for a later body's shell and for the
   * atmosphere pass's ray (Phobos in front of Mars).  Far to near: a body's
   * own pixels hold no depth, so a nearer body drawn later lands in front
   * of it.  Last, each body's ground sphere depth.
   */
  composite() {
    const {renderer} = this.ui
    const sceneRT = this.ui._sceneRT
    const ready = ({name}) => this.bodies[name]?.status === 'ready'
    const drawn = this.active.filter(ready)
    // Warming bodies first: they draw nothing (no stencil), and so can't
    // cover the shown ones.
    const passes = [...this.warming.filter(ready).map((w) => ({...w, unseen: true})), ...drawn]
    if (passes.length === 0) {
      return
    }
    const cesiumRT = this._cesiumTarget()
    for (const {name, node, unseen} of passes) {
      if (this.bodies[name]?.status !== 'ready') {
        continue
      }
      // Cesium's depth this frame, once its frame is decoded (_decodeInto).
      this.bodies[name].exactDepth = null
      perf.begin('cesium.blit')
      this._blitDepth(sceneRT, cesiumRT)
      perf.end('cesium.blit')
      // resetState() also unbinds three's render target; and the last
      // body's stencil and colour must not carry over to this one.
      renderer.setRenderTarget(cesiumRT)
      renderer.getClearColor(this._clearColor)
      const clearAlpha = renderer.getClearAlpha()
      renderer.setClearColor(0x000000, 0)
      renderer.clear(true, false, true)
      renderer.setClearColor(this._clearColor, clearAlpha)
      this._compositeBody(name, node, unseen)
      if (!unseen && this.bodies[name]?.status === 'ready') {
        perf.begin('cesium.decode')
        this._decodeInto(sceneRT, cesiumRT, name, node)
        perf.end('cesium.decode')
        if (perf.begin('cesium.nightlights')) {
          this._drawNightLights(sceneRT, cesiumRT, name, node)
          perf.end('cesium.nightlights')
        }
      }
    }
    this._drawFadingSurfaces(drawn)
    // Not for a body whose terrain wrote its own depth (_decodeInto), at
    // any height: where its terrain sinks below the sphere (most of Mars,
    // under its datum)
    // the sphere's depth, nearer, covered it, and the band between the
    // terrain's horizon and the sphere's, where Cesium draws nothing, read
    // as ground with the stars through it.  Left without depth, the pass
    // takes that band for a gap in the ground and draws it the horizon's
    // haze.
    perf.begin('cesium.ground')
    this._writeGroundDepths(drawn.filter(({name}) => !this._terrainDepth(name)))
    perf.end('cesium.ground')
  }


  /**
   * Bring one body's Cesium frame from _cesiumRT into _sceneRT,
   * premultiplied-over, in _sceneRT's units.
   *
   * @param {object} sceneRT
   * @param {object} cesiumRT
   * @param {string} name
   * @param {object} node The body's node
   */
  _decodeInto(sceneRT, cesiumRT, name, node) {
    const {renderer} = this.ui
    const u = this.decode.material.uniforms
    u.tCesium.value = cesiumRT.texture
    u.uHdr.value = this.ui.hdr === true ? 1 : 0
    // The frame is lit at the body's own irradiance: the body's gain takes
    // it to exposure units at the body's keyed exposure, and the renderer's
    // exposure over that (the metered gain, the easing between targets,
    // another body targeted; ThreeUi.exposureOf) to the buffer's, as
    // celestiary's own surface and the sky are.
    u.uGain.value = bodyGain(name) * (this.ui.exposureOf?.(node) ?? 1)
    // Cesium's own depth, exact (_exactDepth; design/NewYorkPeer.md): its
    // log depth, 2^(z · log2(far − near + 1)) − 1 + near, is the distance
    // along the view axis (uDepth: near, log2(far − near + 1)), over the
    // ray's cosine the distance along it.  It becomes this pixel's depth, for
    // the atmosphere pass, at any height (_terrainDepth); without it (a frame
    // of several frusta, a guest page before GUEST_VERSION 7) the ground
    // sphere's depth serves (_writeGroundDepths).
    const body = this.bodies[name]
    const exact = this._exactDepth(body)
    body.exactDepth = exact
    this.decode.material.depthWrite = this._terrainDepth(name)
    if (exact) {
      u.uDepth.value.set(exact.near, exact.logRange)
      this._cesiumDepth ??= new ExternalTexture()
      this._cesiumDepth.sourceTexture = exact.texture
    }
    // None without it: the last one may have been deleted since (a resize).
    u.tDepth.value = exact ? this._cesiumDepth : null
    // A tileset's shader writes its light log-encoded (sunlitShader), a
    // globe sRGB-encoded (globe.imagerySrgb).
    u.uEncoding.value = frameEncoding(CESIUM_BODIES[name], body)
    u.uProjection.value.copy(this.ui.camera.projectionMatrix)
    u.uProjectionInverse.value.copy(this.ui.camera.projectionMatrixInverse)
    // The ground's light through the air, as celestiary's surface takes it
    // (groundLight.js; CESIUM.md, "The ground's light"): the body's sphere
    // and the Sun in view space, for each pixel's Sun.
    updateGroundLight(u, node.props.atmosphere)
    const {camera} = this.ui
    node.getWorldPosition(this._lightsCenter)
    u.uSun.value.copy(this._sunPos).sub(this._lightsCenter).normalize().transformDirection(camera.matrixWorldInverse)
    u.uCenter.value.copy(this._lightsCenter).applyMatrix4(camera.matrixWorldInverse)
    u.uRadius.value = node.props.radius.scalar
    // The frame's floor, which the decode recovers the albedo by: a globe's
    // albedoFloor, taken out (none from a guest page before GUEST_VERSION
    // 5); a tileset's nightFloor (Mars's), kept.
    const config = CESIUM_BODIES[name] ?? {}
    const albedoFloor = body?.remote && (body.guestVersion ?? GUEST_VERSION) < 5 ? 0 : (config.albedoFloor ?? 0)
    u.uNightFloor.value = albedoFloor || (config.nightFloor ?? 0)
    u.uKeepFloor.value = albedoFloor ? 0 : 1
    renderer.setRenderTarget(sceneRT)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.decodeScene, this.decodeCamera)
    renderer.autoClear = autoClear
  }


  /**
   * Night lights, for a body with a `nightImagery` layer (Earth): a second
   * Cesium frame of the globe with only that layer on, unlit, added to
   * _sceneRT as emitted light.  CESIUM.md, "Night lights".
   *
   * Not through the day frame: Cesium multiplies a globe's imagery by its
   * lighting, which is 0 on the night side (and its night alpha only
   * chooses which imagery is blended in before that), and the frame's 8
   * bits hold the lit surface up to 1, where the lights are ~1e-5 of a
   * sunlit white.  The lights pass has the whole frame: the layer's
   * values, sRGB-encoded (the globe's imagerySrgb decodes and encodes them
   * back, unlit), decoded as celestiary's night texture is, and scaled to
   * exposure units (newLightsMaterial), where each pixel's
   * terminator band is computed as celestiary's surface does it.
   *
   * Runs in the stencil the day frame left in _cesiumRT (only its colour is
   * cleared), after the day decode, since that wrote the terrain's depth,
   * which the stencil shell's depth test would hit.  Skipped where it can't
   * show (_lightsShow).
   *
   * @param {object} sceneRT
   * @param {object} cesiumRT
   * @param {string} name
   * @param {object} node The body's node
   */
  _drawNightLights(sceneRT, cesiumRT, name, node) {
    const body = this.bodies[name]
    if (body?.remote) {
      // A guest page's lights part, drained with its day frame.
      this.guests?.drawLights(sceneRT, body, node)
      return
    }
    if (!this._lightsShow(body)) {
      return
    }
    const {renderer} = this.ui
    // The city black, not hidden: its buildings must hide the imagery's
    // lights on the ground under and behind them.  Hidden, the globe's
    // lights drew in the city's pixels (the day frame's stencil), Black
    // Marble's ~500 m texels seen through the buildings: blocky blue bands
    // on the facades at night's gain (CESIUM.md, "New York", the night's
    // bands).  Its own lights don't fit this frame yet (what's left).
    // `_newYorkLightsHidden` puts back the old way, for newYorkDebug's A/B.
    const city = name === 'earth' ? this._newYork?.city : null
    const hide = city && this._newYorkLightsHidden === true
    const cityShown = city?.renderer.show
    if (hide) {
      city.setShown(false)
    } else {
      city?.setOccluding?.(true)
    }
    renderer.setRenderTarget(cesiumRT)
    renderer.getClearColor(this._clearColor)
    const clearAlpha = renderer.getClearAlpha()
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, false, false)
    renderer.setClearColor(this._clearColor, clearAlpha)
    body.Cesium.Ellipsoid.default = body.ellipsoid
    try {
      // Only the night layer, unlit, on black.
      renderNightLights(body, () => body.link.frame(() => {
        body.widget.render()
      }))
    } catch (err) {
      // The lights are an extra: without them the body's Cesium layer
      // stays, as the day frame already drew.
      console.warn(`[cesium layer] ${name} night lights pass failed; drawing no lights`, err)
      body.night = null
      return
    } finally {
      if (hide) {
        city.setShown(cityShown)
      } else {
        city?.setOccluding?.(false)
      }
    }
    renderer.resetState()
    this._decodeLights(sceneRT, cesiumRT, node)
  }


  /**
   * Add a night lights' frame, in a render target, into the scene's render:
   * Cesium's (_drawNightLights) or a guest page's lights part
   * (_drawGuestLights).
   *
   * @param {object} sceneRT
   * @param {object} lightsRT Holding the lights' frame
   * @param {object} node The body's node
   * @param {boolean} [srgb] Whether the frame is sRGB-encoded: a guest page's
   *   before GUEST_VERSION 4 holds the layer's values as stored, read linear
   */
  _decodeLights(sceneRT, lightsRT, node, srgb = true) {
    const {renderer, camera} = this.ui
    // The decode: the body's sphere and the Sun in view space, for each
    // pixel's N·L.
    const u = this.lights.material.uniforms
    u.tCesium.value = lightsRT.texture
    u.uHdr.value = this.ui.hdr === true ? 1 : 0
    u.uGain.value = nightLightRadiance() * renderer.toneMappingExposure
    u.uSrgb.value = srgb ? 1 : 0
    u.uProjectionInverse.value.copy(camera.projectionMatrixInverse)
    node.getWorldPosition(this._lightsCenter)
    this._lightsSun.copy(this._sunPos).sub(this._lightsCenter).normalize()
        .transformDirection(camera.matrixWorldInverse)
    this._lightsCenter.applyMatrix4(camera.matrixWorldInverse)
    u.uCenter.value.copy(this._lightsCenter)
    u.uSun.value.copy(this._lightsSun)
    u.uRadius.value = node.props.radius.scalar
    renderer.setRenderTarget(sceneRT)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.lightsScene, this.decodeCamera)
    renderer.autoClear = autoClear
  }


  /**
   * Whether the night lights' frame can show this frame (CESIUM.md, "Night
   * lights", When).  Not where no ray in the frustum meets the night side
   * (frames.nightInView, from _setCesiumView): the pass would add nothing.
   * Nor where the brightest light it could add, a full-white texel fully on
   * the night side (nightLightRadiance × the exposure: the pass's own gain),
   * is under half a display step: the atmosphere pass only dims it (T ≤ 1)
   * and the tone map's slope is at most 1, so no pixel moves by more than
   * one level of 255 (by day the lights are 4.5e-5 of a sunlit white).
   * Except on the frames the meter samples (ThreeUi.isMeterFrame, every
   * METER_EVERY_FRAMES): it takes the log of each pixel, and a light far
   * under a display step is still far over its floor on black ground, so the
   * gain would follow the lights' skipping.  Those frames draw them, and the
   * meter reads what it always did.
   *
   * @param {object} body
   * @returns {boolean}
   */
  _lightsShow(body) {
    if (!body?.night || !body.nightInView) {
      return false
    }
    return this._lightsVisible() || this._meterFrame()
  }


  /**
   * @returns {boolean} Whether the night lights' brightest is a display
   *   step or more at this exposure (_lightsShow)
   */
  _lightsVisible() {
    const brightest = nightLightRadiance() * this.ui.renderer.toneMappingExposure
    return !(brightest < LIGHTS_DISPLAY_STEP)
  }


  /**
   * NASA GIBS's acknowledgement (gibs.js) while Earth's layer draws its
   * night lights, VIIRS Black Marble from GIBS (CESIUM.md, "Night lights"):
   * the layer active, some night in view, and the lights bright enough to
   * show.  Celestiary's own Earth's lights are the bundled texture, from
   * NASA Earth Observatory, not GIBS.
   */
  _creditNightLights() {
    const earth = this.bodies.earth
    const drawn = Boolean(earth?.night && earth.nightInView && this.active.some((a) => a.name === 'earth') &&
      this._lightsVisible())
    if (drawn !== (this._lightsCredited ?? false)) {
      this._lightsCredited = drawn
      creditGibs('night-lights', drawn)
    }
  }


  /**
   * @returns {boolean} Whether ThreeUi's meter samples this frame
   *   (ThreeUi.isMeterFrame, the one place that says so; the asynchronous
   *   readback reads that frame's pixels a frame or more later, but they are
   *   this frame's).  True when that's unknown.
   */
  _meterFrame() {
    return typeof this.ui.isMeterFrame === 'function' ? this.ui.isMeterFrame() : true
  }


  /**
   * @param {string} name
   * @returns {boolean} Whether the body's terrain depth becomes
   *   celestiary's this frame (_decodeInto), in place of its ground
   *   sphere's (_writeGroundDepths): when its frame has Cesium's exact
   *   depth (_exactDepth), at any height, and not while celestiary's own
   *   surface is still drawn over it, fading (_drawFadingSurfaces), where
   *   the terrain's depth, nearer than the sphere, would hide it.
   *
   * Until #392 the terrain's distance came in the frame's alpha, 8 bits
   * (the post-process stage of distance.js, gone), and served only below
   * 20 km: from higher up 8 bits over the ground in view were too coarse
   * (from orbit the terrain read in front of the atmosphere and went
   * unhazed; from 37 km, rings of speckle in its haze).
   */
  _terrainDepth(name) {
    return this.fadeOf(name) >= 1 && Boolean(this.bodies[name]?.exactDepth)
  }


  /**
   * Cesium's own depth for a body's frame, just drawn, exact: the depth
   * texture its scene drew, in this page's context, where the NetGL replay
   * made it, and the near and far of its one frustum, which its log depth
   * was written with.  From a guest page, by the id it names in its status
   * (GuestPages.depthOf); from Cesium on this page, by the recorder's own id
   * for it (cesium-guest/depth.js pageDepth), the same replay's lookup.
   *
   * @param {object} body
   * @returns {?{texture: object, near: number, logRange: number}} Null for a
   *   frame of several frusta, whose depth is per frustum, or no texture
   */
  _exactDepth(body) {
    if (body?.remote) {
      return this.guests?.depthOf(body) ?? null
    }
    return body?.widget ? pageDepth(body.widget.scene, body.guest?.core, body.link?.replay) : null
  }


  /**
   * Crossfade: over a body's Cesium layer as it takes over, draw
   * celestiary's own surface again, fading from opaque to clear (fadeOf).
   * The surface is hidden for the scene render (_hideSurface), so it's
   * drawn here alone, on FADE_LAYER with the scene's lights.
   *
   * @param {Array<{name: string, node: object}>} drawn
   */
  _drawFadingSurfaces(drawn) {
    const fading = drawn.filter(({name}) => this.fadeOf(name) < 1)
    if (fading.length === 0) {
      return
    }
    const {renderer, camera, scene} = this.ui
    if (!this._lightsInFadeLayer) {
      scene.traverse((obj) => {
        if (obj.isLight) {
          obj.layers.enable(FADE_LAYER)
        }
      })
      this._lightsInFadeLayer = true
    }
    renderer.setRenderTarget(this.ui._sceneRT)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    for (const {name, node} of fading) {
      const surface = node.getObjectByName(SURFACE_GROUP_NAME)
      if (!surface) {
        continue
      }
      const opacity = 1 - this.fadeOf(name)
      const restore = []
      surface.traverse((obj) => {
        // Meshes only: the group's guides (an AxesHelper inside the
        // planet) are hidden by the opaque surface, but not the fading one.
        if (!obj.isMesh) {
          return
        }
        obj.layers.enable(FADE_LAYER)
        for (const m of [obj.material ?? []].flat()) {
          restore.push([m, m.transparent, m.opacity])
          m.transparent = true
          m.opacity *= opacity
        }
      })
      const visible = surface.visible
      surface.visible = true
      camera.layers.set(FADE_LAYER)
      renderer.render(scene, camera)
      camera.layers.set(0)
      surface.visible = visible
      for (const [m, transparent, o] of restore) {
        m.transparent = transparent
        m.opacity = o
      }
    }
    renderer.autoClear = autoClear
  }


  /**
   * @param {string} name
   * @param {object} node
   * @param {boolean} unseen Render Cesium's frame, so its tiles stream, but
   *   show none of it: without the stencil shell, no pixel admits it.
   */
  _compositeBody(name, node, unseen = false) {
    const body = this.bodies[name]
    const {renderer, camera} = this.ui

    // 1. Stencil = 1 wherever the body's (atmosphere-sized) ellipsoid is
    // visible past celestiary's own geometry.
    if (!unseen) {
      const {radii: [rx, ry, rz], shellScale: s} = CESIUM_BODIES[name]
      // ECEF (x, y, z) radii → body frame (x, z, y); see frames.js.
      this.shell.matrix.copy(node.matrixWorld).multiply(this._shellScale.makeScale(rx * s, rz * s, ry * s))
      this.shell.matrixWorldNeedsUpdate = true
      const autoClear = renderer.autoClear
      renderer.autoClear = false
      perf.begin('cesium.shell')
      renderer.render(this.shellScene, camera)
      perf.end('cesium.shell')
      renderer.autoClear = autoClear
    }

    // 2. Cesium, from celestiary's camera, into the stencilled pixels.
    if (body.remote) {
      // A guest page's frames, as they came: this frame's view's, or, if
      // it's still out, the last one again (the receiver's re-run),
      // corrected to this frame's camera (GuestPages._correction).
      body.node = node
      this.guests.beforeDrain(body, unseen)
      perf.begin('cesium.replay')
      const drew = body.receiver.drain()
      perf.end('cesium.replay')
      renderer.resetState()
      this.guests.afterDrain(body, drew, unseen)
      return
    }
    this._setCesiumView(name, body, node)
    const sky = body.widget.scene.skyAtmosphere
    if (sky && CESIUM_BODIES[name].atmosphere) {
      // Crossfade Cesium's sky in (off the body's disc, where celestiary's
      // surface doesn't cover it): -1 is black, and so transparent.
      sky.brightnessShift = this.fadeOf(name) - 1
    }
    // Ellipsoid.default is global and read lazily all over Cesium; with more
    // than one body's widget in the page, it must be this body's while it
    // renders.
    body.Cesium.Ellipsoid.default = body.ellipsoid
    try {
      perf.begin('cesium.replay')
      body.link.frame(() => {
        body.widget.resize()
        body.widget.render()
      })
      perf.end('cesium.replay')
      body.frames = (body.frames ?? 0) + 1
    } catch (err) {
      this._fail(name, err)
    }
    renderer.resetState()
  }


  /**
   * @param {object} node A body's rotating node
   * @returns {number} How much of the body's atmosphere its Cesium layer
   *   draws, 0 to 1: 0 when it doesn't (celestiary's pass draws it all),
   *   rising to 1 over the crossfade as the layer takes over.
   */
  atmosphereShare(node) {
    const a = node === null ? null : this.active.find((x) => x.node === node)
    return a && CESIUM_BODIES[a.name].atmosphere ? this.fadeOf(a.name) : 0
  }


  /**
   * Height of the terrain under the camera over the body's sphere (which
   * matches its height over Cesium's ellipsoid: ellipsoidCameraPosition),
   * for zoom and the camera's ground floor.  Sampled every GROUND_SAMPLE_MS
   * while the camera is within GROUND_SAMPLE_BELOW_M of the surface.
   *
   * @param {object} node A body's rotating node
   * @returns {number|null} Metres, or null when no active layer knows it
   */
  groundHeight(node) {
    const a = this.active.find((x) => x.node === node)
    return a ? this.bodies[a.name]?.groundHeight ?? null : null
  }


  /**
   * Whether the terrain height under the camera is still to come: the
   * body's Cesium layer is wanted (isCesiumBody, and chosen) and hasn't
   * failed, and no height is known yet (the layer is loading, or loaded
   * but not active until its tiles for the view are in).  The camera's
   * ground floor (ThreeUI._keepAboveGround) waits for it instead of lifting
   * a camera restored below the sphere (a permalink from Valles Marineris,
   * or the Dead Sea) to the sphere, where it then stayed, hundreds of
   * metres over the ground, once the terrain came in.
   *
   * @param {object} node A body's rotating node
   * @returns {boolean}
   */
  groundPending(node) {
    const name = node?.props?.name
    if (!name || !this._wanted(name) || this.groundHeight(node) !== null) {
      return false
    }
    return this.bodies[name]?.status !== 'error'
  }


  /**
   * What a travel compiles on the way to a body with a Cesium layer
   * (design/Transitions.md): the passes that bring its frames into the
   * scene buffer, each with the scene and camera it draws with.  Their
   * programs were compiled on the frame the layer first drew, as Earth
   * reached 6 px.
   *
   * @param {string} name
   * @returns {Array<{node: object, scene: object, camera: ?object}>} None
   *   for a body without a layer on offer
   */
  warmTargets(name) {
    if (!isCesiumBody(name)) {
      return []
    }
    return [
      {node: this.decode, scene: this.decodeScene, camera: this.decodeCamera},
      {node: this.lights, scene: this.lightsScene, camera: this.decodeCamera},
      {node: this.shell, scene: this.shellScene, camera: null},
      {node: this.ground, scene: this.groundScene, camera: null},
    ]
  }


  /**
   * @param {string} name
   * @returns {boolean} Whether the body's Cesium layer is to be drawn: the
   *   layers aren't suspended (the homepage), the body has one on offer
   *   (isCesiumBody) and the user's choice for it, or the default, is
   *   Cesium
   */
  _wanted(name) {
    return !this.suspended && isCesiumBody(name) && bodyLayer(this.ui.useStore?.getState()?.bodyLayers, name) === 'cesium'
  }


  /**
   * Height of the terrain at a point, for landing there: over the body's
   * sphere, as groundHeight.  From the tiles loaded so far, which may be
   * coarse; the ground floor refines it as the camera arrives.
   *
   * @param {object} node A body's rotating node
   * @param {number} lat Degrees
   * @param {number} lng Degrees, east-positive
   * @returns {number|null} Metres, or null when no active layer knows it
   *   here (a guest page's answers by message: requestGroundHeight)
   */
  groundHeightAt(node, lat, lng) {
    const a = this.active.find((x) => x.node === node)
    const body = a && this.bodies[a.name]
    if (!body?.widget) {
      return null
    }
    const surface = bodyToEcef(latLngAltToBodyFixed(lat, lng, 0, node.props.radius.scalar))
    const carto = body.ellipsoid.cartesianToCartographic(new body.Cesium.Cartesian3(...surface))
    return carto ? terrainHeight(body, a.name, carto) : null
  }


  /**
   * @param {object} body
   * @param {string} name
   */
  _sampleGround(body, name) {
    sampleGround(body, name, this._now)
  }


  /**
   * @param {object} node A body's rotating node
   * @returns {boolean} Whether a Cesium layer draws it this frame
   */
  isActive(node) {
    return this.active.some((a) => a.node === node)
  }


  /**
   * @param {string} name
   * @returns {number} How far the body's crossfade from celestiary's
   *   surface to Cesium's has got, 0 to 1 over FADE_MS from when its tiles
   *   were in; 1 if it had none.
   */
  fadeOf(name) {
    const start = this.bodies[name]?.fadeStart
    return start === undefined ? 1 : Math.min(1, (this._now - start) / FADE_MS)
  }


  /**
   * Celestiary's atmosphere pass reads _sceneRT's depth: how far each ray
   * travels through the atmosphere, and, inside it, ground from sky (a ray
   * that meets the ground sphere but reads as background is taken for a
   * gap in the surface mesh and hazed over).  A Cesium body's pixels hold
   * celestiary's depth with the body's own surface hidden: background.  So
   * write each body's ground sphere, the sphere the pass integrates
   * against, depth-tested: whatever celestiary drew in front of it (Phobos)
   * keeps its depth.
   *
   * @param {Array<{node: object}>} drawn
   */
  _writeGroundDepths(drawn) {
    const {renderer, camera} = this.ui
    renderer.setRenderTarget(this.ui._sceneRT)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    for (const {node} of drawn) {
      const r = node.props.radius.scalar
      this.ground.matrix.copy(node.matrixWorld).multiply(this._shellScale.makeScale(r, r, r))
      this.ground.matrixWorldNeedsUpdate = true
      renderer.render(this.groundScene, camera)
    }
    renderer.autoClear = autoClear
  }


  /**
   * @param {string} [key] The target's field: _cesiumRT, or a guest page's
   *   night lights' _lightsRT (GuestPages.lightsTarget), made alike
   * @returns {object} _cesiumRT: where Cesium's frames draw, the size of
   *   _sceneRT, 8-bit colour (what Cesium hands over is 8-bit already) and
   *   a depth-stencil texture like _sceneRT's, for the depth copy
   */
  _cesiumTarget(key = '_cesiumRT') {
    const sceneRT = this.ui._sceneRT
    if (!this[key]) {
      // Nearest: the decode reads each texel as it is.  Filtered, a pixel
      // just off the terrain's edge read a sliver of its alpha, a distance
      // of ~0, and drew black, nearest the camera.
      const rt = new WebGLRenderTarget(sceneRT.width, sceneRT.height,
          {stencilBuffer: true, minFilter: NearestFilter, magFilter: NearestFilter})
      rt.depthTexture = new DepthTexture()
      rt.depthTexture.format = DepthStencilFormat
      rt.depthTexture.type = UnsignedInt248Type
      this[key] = rt
    }
    const rt = this[key]
    if (rt.width !== sceneRT.width || rt.height !== sceneRT.height) {
      rt.setSize(sceneRT.width, sceneRT.height)
    }
    this.ui.renderer.initRenderTarget(rt)
    return rt
  }


  /**
   * Copy depth, and the stencil if asked, between two same-size
   * DEPTH24_STENCIL8 render targets.
   *
   * @param {object} from
   * @param {object} to
   * @param {boolean} [stencil]
   */
  _blitDepth(from, to, stencil = false) {
    const {renderer} = this.ui
    const gl = renderer.getContext()
    // The blit honours the scissor test.
    renderer.resetState()
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.properties.get(from).__webglFramebuffer)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(to).__webglFramebuffer)
    const bits = gl.DEPTH_BUFFER_BIT | (stencil ? gl.STENCIL_BUFFER_BIT : 0)
    gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, bits, gl.NEAREST)
    renderer.resetState()
  }


  /**
   * The Cesium layer is in range wherever celestiary would draw the body as
   * a mesh rather than a point (see meshRange).
   *
   * @param {object} target
   * @returns {string|null} The target's name, if in range of a Cesium layer
   */
  _nearBody(target) {
    const name = target?.props?.name
    if (!name || !isCesiumBody(name)) {
      return null
    }
    target.getWorldPosition(this._bodyPos)
    this.ui.camera.getWorldPosition(this._camPos)
    const distance = this._camPos.distanceTo(this._bodyPos) * fovScale(this.ui.camera)
    return distance < meshRange(target) ? name : null
  }


  /**
   * A Cesium body is drawn when it can show (CESIUM.md, "Activation"): in
   * range (see _nearBody), at least MIN_PIXEL_RADIUS in radius (smaller,
   * Cesium would draw nothing celestiary's own mesh doesn't), not hidden
   * behind another Cesium body's ground (from Earth's surface looking down,
   * the Moon under the horizon was drawn, 21 draws and 11 full-screen passes
   * in its shadow context and the replay), and in the camera's frustum
   * (not off-screen, nor behind the camera).
   *
   * @param {string} name
   * @param {object} node
   * @returns {number|null} Camera distance to the body's centre, or null if
   *   it isn't drawn this frame
   */
  _visibleAt(name, node) {
    const {camera} = this.ui
    node.getWorldPosition(this._bodyPos)
    camera.getWorldPosition(this._camPos)
    const distance = this._camPos.distanceTo(this._bodyPos)
    if (distance * fovScale(camera) >= meshRange(node)) {
      return null
    }
    const {radii, shellScale} = CESIUM_BODIES[name]
    const radius = shellScale * Math.max(...radii)
    if (distance > radius) {
      const halfFov = camera.fov * toRad / 2
      const pixels = Math.tan(Math.asin(radius / distance)) / Math.tan(halfFov) * this.ui.height / 2
      if (pixels < MIN_PIXEL_RADIUS) {
        return null
      }
    }
    if (this._occluded(name, radius)) {
      return null
    }
    this._viewProj.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix)
    this._frustum.setFromProjectionMatrix(this._viewProj)
    return this._frustum.intersectsSphere(this._sphere.set(this._bodyPos, radius)) ? distance : null
  }


  /**
   * @param {string} name A Cesium body, its node's world position in
   *   _bodyPos and the camera's in _camPos (_visibleAt)
   * @param {number} radius Its stencil shell's radius
   * @returns {boolean} Whether another Cesium body's ground hides all of it
   *   (visibility.hiddenBehind): the Moon under Earth's horizon, Earth
   *   behind the Moon from its far side
   */
  _occluded(name, radius) {
    for (const other of Object.keys(CESIUM_BODIES)) {
      const node = other === name ? null : this.ui.sceneManager?.objects?.[other]
      const sphere = node?.props?.radius?.scalar
      if (!sphere) {
        continue
      }
      const ground = OCCLUDER_SCALE * Math.min(sphere, ...CESIUM_BODIES[other].radii)
      node.getWorldPosition(this._occluderPos)
      if (hiddenBehind(this._camPos, this._bodyPos, radius, this._occluderPos, ground)) {
        return true
      }
    }
    return false
  }


  /**
   * Hide the body's celestiary surface group.  Not its places: the labels
   * draw in the overlay pass after the composite, with no depth test and a
   * back-hemisphere discard, so they sit over Cesium's globe and drop off
   * its far side (#172).
   *
   * @param {object} node
   */
  _hideSurface(node) {
    const surface = node.getObjectByName(SURFACE_GROUP_NAME)
    if (!surface) {
      return
    }
    if (!this.hidden.has(surface)) {
      this.hidden.set(surface, surface.visible)
    }
    surface.visible = false
  }


  /**
   * Show one active body's Cesium credits: the nearest's.  Every widget
   * carries the same ion logo and links, so showing each active body's
   * stacks near-duplicate rows (Earth and the Moon, say).
   */
  _showCredits() {
    if (!this.credits) {
      return
    }
    const shown = this._creditedBody()
    if (shown !== this._credited) {
      this._credited = shown
      if (!shown) {
        removeCredit(CESIUM_CREDIT_ID)
      }
      for (const [name, body] of Object.entries(this.bodies)) {
        if (body.credits) {
          body.credits.style.display = name === shown ? 'inline' : 'none'
        }
      }
    }
    if (shown) {
      // In the credits footer (credits.js, ui/CreditsFooter.jsx) while shown:
      // on arrival in full, then the ion logo alone, which ion's terms want
      // on screen; but whole while Bing's imagery is drawn, whose terms
      // forbid minimising its attribution (CESIUM.md, "Credits").  The same
      // credit again changes nothing, so this runs each frame.
      const bing = bingShown(this.credits)
      addCredit(CESIUM_CREDIT_ID, {element: this.credits},
          {order: 0, persistence: bing ? 'while-shown' : 'timed', keepsLogo: true})
    }
  }


  /**
   * @returns {?string} the body whose credits show: the nearest active one
   *     with some of its ground in the frame, or null when there's none, as
   *     from the ground looking up into the sky (CESIUM.md, "Credits stand
   *     back"): no ion data on screen, and no bright logo over the stars.
   */
  _creditedBody() {
    const {camera} = this.ui
    camera.getWorldPosition(this._camPos)
    camera.getWorldDirection(this._viewDir)
    const half = halfDiagonal(camera.fov, camera.aspect)
    for (let i = this.active.length - 1; i >= 0; i--) {
      const {name, node} = this.active[i]
      const ground = node.props?.radius?.scalar ?? Math.min(...CESIUM_BODIES[name].radii)
      node.getWorldPosition(this._bodyPos)
      if (groundInView(this._camPos, this._viewDir, half, this._bodyPos, ground)) {
        return name
      }
    }
    return null
  }


  /** Put back everything _hideSurface hid. */
  _restore() {
    for (const [obj, visible] of this.hidden) {
      obj.visible = visible
    }
    this.hidden.clear()
  }


  /**
   * @param {object} body
   * @param {object} node
   */
  _setCesiumView(name, body, node) {
    const view = this._viewOf(name, node)
    // The page's own Cesium's near capped as a guest page's (applyNear).
    view.nearCap = this.pageNearCap
    applyView(body, view)
    if (name === 'earth') {
      this._updateNewYork(body, view.position)
      // The day's sea ice, from celestiary's own map (seaIceLayer.js, in
      // the sea ice's chunk: Planet.newSeaIceNode).
      node.seaIce?.userData.syncCesium?.(body, this.ui.sceneManager?.seaIceShown?.() ?? true)
    }
    this._sampleGround(body, name)
    body.nightInView = this._nightInView(body, name, node, view)
  }


  /**
   * Whether any of the night side is in the frame, for the lights' pass
   * (_lightsShow): out to Cesium's shell, where its pixels end.
   *
   * @param {object} body
   * @param {string} name
   * @param {object} node The body's node
   * @param {object} view This frame's (_viewOf), which set _lastEcefView
   * @returns {boolean}
   */
  _nightInView(body, name, node, view) {
    if (!body.night) {
      return false
    }
    const {camera} = this.ui
    const {radii, shellScale} = CESIUM_BODIES[name]
    return nightInView(this._lastEcefView, camera.fov * toRad, camera.aspect, view.sunDirection,
        node.props.radius.scalar, shellScale * Math.max(...radii))
  }


  /**
   * A body's view this frame, as plain data for cesiumBody.applyView: here,
   * or posted to the Cesium guest page.
   *
   * @param {string} name
   * @param {object} node The body's rotating node
   * @returns {object} See cesiumBody.applyView
   */
  _viewOf(name, node) {
    const {camera, width, height} = this.ui
    const view = cameraToEcefView(camera.matrixWorld, node.matrixWorld)
    this._lastEcefView = view
    // On the same ray from the body's centre, at the same height over
    // Cesium's ellipsoid as over celestiary's sphere (see
    // frames.ellipsoidCameraPosition).
    const {radii, shellScale} = CESIUM_BODIES[name]
    const position = ellipsoidCameraPosition(view.position, node.props.radius.scalar, radii)
    // The camera's height over the sphere (New York's range, newYork.js).
    const heightM = Math.hypot(...view.position) - node.props.radius.scalar
    // Cesium's default far plane (5e8 m) would clip the body from beyond
    // ~80 Earth radii; the layer is in range out to the mesh range.
    const bodyExtent = 2 * shellScale * Math.max(...radii)
    const fovyRad = camera.fov * toRad
    // Celestiary's Sun is at the world origin of its world group.
    this._sunPos.set(0, 0, 0)
    if (this.ui.scene?.getObjectByName) {
      const world = this.ui.scene.getObjectByName('WorldGroup')
      if (world) {
        world.getWorldPosition(this._sunPos)
      }
    }
    return {
      name,
      position,
      direction: view.direction,
      up: view.up,
      far: Math.max(DEFAULT_FAR, Math.hypot(...view.position) + bodyExtent),
      fov: cesiumFov(fovyRad, width / Math.max(1, height)),
      size: [width, height],
      // No finer detail than for pixels of MIN_PIXEL_ANGLE (detail.js): at a
      // telescope's field, Cesium asked for sub-metre tiles kilometres off
      // and ran the page out of memory (#176).
      detail: detailScale(fovyRad, height),
      fovyRad,
      heightM,
      sunDirection: sunLightDirectionEcef(node.matrixWorld, this._sunPos),
      month: this._month(),
      monthBlend: this._monthBlend(),
      earthshine: CESIUM_BODIES[name].earthshine ? this._earthshineOf(node) : null,
    }
  }


  /**
   * The Moon's earthshine for its tileset's shader (sunlitShader): Earth's
   * direction in the Moon's ECEF frame, and its light there as a fraction
   * of the Sun's (lunarPhotometry.js earthshineFraction), from Earth's phase seen
   * from the Moon.  Needs the Sun's position, which _viewOf sets first.
   *
   * @param {object} node The Moon's node
   * @returns {{level: number, direction: Array<number>}|null} The light's
   *   level, and Earth's direction (ECEF), or null without Earth
   */
  _earthshineOf(node) {
    const earth = this.ui.sceneManager?.objects?.earth
    if (!earth) {
      return null
    }
    earth.getWorldPosition(this._earthPos)
    this._moonPos.setFromMatrixPosition(node.matrixWorld)
    this._toSun.copy(this._sunPos).sub(this._earthPos)
    this._toMoon.copy(this._moonPos).sub(this._earthPos)
    const level = earthshineFraction(this._toSun.angleTo(this._toMoon), this._toMoon.length())
    // The light's direction from Earth is the Moon's direction to Earth,
    // negated: sunLightDirectionEcef gives the direction light travels.
    const travel = sunLightDirectionEcef(node.matrixWorld, this._earthPos)
    return {level, direction: [-travel[0], -travel[1], -travel[2]]}
  }


  /**
   * Start loading the target's Cesium bodies (preloadNames) when it
   * changes, before they're in range: Cesium's import and the widget then
   * aren't what the approach waits on.
   *
   * @param {object} target
   * @param {function(string): boolean} wanted
   */
  _preload(target, wanted) {
    if (target === this._preloadedFor) {
      return
    }
    this._preloadedFor = target
    for (const name of preloadNames(target)) {
      if (wanted(name) && !this.bodies[name]) {
        this._load(name)
      }
    }
  }


  /**
   * Load Cesium and set up the body's widget and NetGL link; or, with a
   * guest page (?cesium=iframe), the body's iframe and receiver
   * (GuestPages.load, by _loadGuest): a page for each body, Cesium then not
   * loaded here at all.
   *
   * @param {string} name
   */
  async _load(name) {
    if (this.guestPage && !this.guests?.onPage.has(name)) {
      // Loading from now, as _loadGuest's body would say: beforeRender asks
      // for each body until it has one.
      this.bodies[name] = {status: 'loading', guest: true}
      this._publishStatus(name, 'loading')
      let GuestPages
      try {
        ({default: GuestPages} = await import('./guestPages.js'))
      } catch (err) {
        this._fail(name, err)
        return
      }
      this.guests ??= new GuestPages(this, GUEST_VERSION)
      await this._loadGuest(name)
      return
    }
    this.bodies[name] = {status: 'loading'}
    this._publishStatus(name, 'loading')
    try {
      window.CESIUM_BASE_URL ??= new URL('cesium/', document.baseURI).href
      const [Cesium, netgl] = await Promise.all([
        import('cesium'),
        // The three-free entry: what the layers use is all there.
        import('@pablo-mayrgundter/portal-netgl/core'),
      ])
      this.bodies[name] = Object.assign(this._createWidget(name, Cesium, netgl), {status: 'ready'})
      this._publishStatus(name, 'ready')
    } catch (err) {
      this._fail(name, err)
    }
  }


  /**
   * A body's guest page's URL (GuestPages.load): the page, the body, the
   * month, celestiary's data, this page's origin, and New York's options
   * for Earth's city (newYork.js; the guest checks nycGuest against the
   * same list).
   *
   * @param {string} name
   * @returns {URL}
   */
  _guestPageUrl(name) {
    const page = new URL(this.guestPage)
    page.searchParams.set('body', name)
    page.searchParams.set('month', String(this._month()))
    page.searchParams.set('data', absoluteUrl(dataUrl('')))
    page.searchParams.set('host', location.origin)
    if (name === 'earth') {
      if (this.newYork.guestBase !== DEFAULT_GUEST_BASE) {
        page.searchParams.set('nycGuest', this.newYork.guestBase)
      }
      if (this.newYork.shadows) {
        page.searchParams.set('nycShadows', '1')
      }
      if (!this.newYork.lean) {
        page.searchParams.set('nycLean', '0')
      }
    }
    return page
  }


  /**
   * A body's view for its guest page (GuestPages.postViews): _viewOf's, and
   * for Earth the city's range from it, for the layers control
   * (_publishNewYork).
   *
   * @param {string} name
   * @param {object} node
   * @returns {object}
   */
  _guestViewOf(name, node) {
    const view = this._viewOf(name, node)
    if (name === 'earth') {
      this._newYorkRange = newYorkRange(view.position, view.heightM)
    }
    return view
  }


  /**
   * The view matrix (world → eye, ECEF, column-major) a guest page's
   * Cesium would have for this frame's camera: what applyView sets from a
   * posted view, through Cesium's Camera (unit direction and up, right
   * their cross) and Matrix4.computeView.  A late frame's correction is
   * to it (GuestPages._correction).
   *
   * @param {string} name
   * @param {object} node The body's scene node
   * @returns {Array<number>}
   */
  _ecefViewMatrix(name, node) {
    const {p, r, u, d} = this._ecefCamera(name, node)
    return [r[0], u[0], -d[0], 0, r[1], u[1], -d[1], 0, r[2], u[2], -d[2], 0, -dot3(r, p), -dot3(u, p), dot3(d, p), 1]
  }


  /**
   * Cesium's camera for this frame's camera, in ECEF: its position (as
   * _viewOf sends it) and its right, up and direction (unit, as Cesium's
   * Camera keeps them).
   *
   * @param {string} name
   * @param {object} node The body's scene node
   * @returns {{p: Array<number>, r: Array<number>, u: Array<number>, d: Array<number>}}
   */
  _ecefCamera(name, node) {
    const view = cameraToEcefView(this.ui.camera.matrixWorld, node.matrixWorld)
    const p = ellipsoidCameraPosition(view.position, node.props.radius.scalar, CESIUM_BODIES[name].radii)
    const unit = (v) => {
      const n = Math.hypot(v[0], v[1], v[2]) || 1
      return [v[0] / n, v[1] / n, v[2] / n]
    }
    const d = unit(view.direction)
    const u = unit(view.up)
    const r = unit([(d[1] * u[2]) - (d[2] * u[1]), (d[2] * u[0]) - (d[0] * u[2]), (d[0] * u[1]) - (d[1] * u[0])])
    return {p, r, u, d}
  }


  /**
   * A guest page's frame's projection for this frame's camera: its near
   * and far (Cesium's, the z row), with the scales of the camera's field
   * and aspect now.  After a resize the copy to the screen stretches the
   * frame to the new size, which keeps clip space, so the correction must
   * land in this one, not the frame's (GuestPages._correction).
   *
   * @param {Array<number>} projection The frame's (its frame-end's)
   * @returns {Array<number>}
   */
  _ecefProjection(projection) {
    const {camera, width, height} = this.ui
    const y = 1 / Math.tan(camera.fov * toRad / 2)
    const p = Array.from(projection)
    p[0] = y / (width / Math.max(1, height))
    p[5] = y
    return p
  }


  /**
   * A guest page's credits, as data (GuestPages; credits.js), drawn with
   * celestiary's own elements.
   *
   * @param {object} body
   * @param {Array<object>} items
   */
  _showGuestCredits(body, items) {
    showCredits(body.credits, sanitizeCredits(items))
  }


  /**
   * A body's guest page (GuestPages.load).
   *
   * @param {string} name
   * @returns {Promise<void>}
   */
  _loadGuest(name) {
    return this.guests.load(name)
  }


  /**
   * How a body's Cesium frames replay into celestiary's context, from this
   * page's Cesium or a guest page's alike.
   *
   * @param {function(): ?Array<number>} canvasSize The guest canvas's
   *   drawing buffer [w, h], for mapping its viewport onto _cesiumRT
   * @param {object} [body] A guest page's body, whose lights part goes to
   *   its guest pages' lights target (GuestPages.lightsTarget)
   * @returns {object} portal-netgl's replay config
   */
  _replayConfig(canvasSize, body = null) {
    const {renderer} = this.ui
    return {
      // Cesium's "screen" is _cesiumRT, which composite() then brings into
      // celestiary's scene render target; a guest page's lights part's is
      // the guest pages' lights target (beforeFrame sets the part).
      screenFramebuffer: () => renderer.properties.get(body?.part === 'emission' ?
        this.guests.lightsTarget() : this._cesiumTarget()).__webglFramebuffer,
      remapScreenViewport: (x, y, w, h) => {
        const size = canvasSize()
        const target = this._cesiumRT
        if (!size?.[0] || !size?.[1] || !target) {
          return null
        }
        const sx = target.width / size[0]
        const sy = target.height / size[1]
        return [Math.round(x * sx), Math.round(y * sy), Math.round(w * sx), Math.round(h * sy)]
      },
      screen: {stencil: {ref: STENCIL_REF}, blend: 'premultiplied-over', clear: 'depth-only'},
    }
  }


  /**
   * A body's credits' element, under the one container they share; made
   * with the first.  _showCredits shows the active body's, and puts the
   * container in the credits footer (CESIUM.md, "Credits").
   *
   * @returns {HTMLElement}
   */
  _creditsFor() {
    if (!this.credits) {
      this.credits = document.createElement('span')
      this.credits.id = 'cesium-credits'
    }
    const credits = document.createElement('span')
    credits.style.display = 'none'
    this.credits.appendChild(credits)
    return credits
  }


  /**
   * @param {string} name
   * @param {object} Cesium
   * @param {object} netgl
   * @returns {object}
   */
  _createWidget(name, Cesium, netgl) {
    const {renderer} = this.ui
    const container = document.createElement('div')
    // Hidden but laid out: Cesium sizes its canvas from its container.
    Object.assign(container.style, {
      position: 'fixed', left: '0', top: '0', visibility: 'hidden', pointerEvents: 'none', zIndex: '-1',
      width: `${this.ui.width}px`, height: `${this.ui.height}px`,
    })
    document.body.appendChild(container)
    const credits = this._creditsFor()

    let widget = null
    const link = netgl.makeNetGLImmediateLink({
      gl: renderer.getContext(),
      replay: this._replayConfig(() => (widget?.canvas ? [widget.canvas.width, widget.canvas.height] : null)),
      onError: (err) => console.warn('[cesium layer] replay error:', err),
    })
    const guest = netgl.makeNetGLCesiumGuest({transport: link.transport, webgl: {alpha: true}, shadowDraws: this.shadowDraws})
    const body = createWidget(Cesium, name, {
      container,
      contextOptions: guest.contextOptions,
      creditContainer: credits,
      // "Data attribution" opens its list over the page, not in the hidden
      // widget's own element.
      creditViewport: document.body,
      month: this._month(),
      token: ionToken(),
      onError: (err) => this._fail(name, err),
    })
    widget = body.widget
    guest.attach(widget.scene)
    perf.attachCesium(name, link, guest)
    return Object.assign(body, {netgl, link, guest, container})
  }


  /**
   * Slop New York (CESIUM.md, "New York"): load it the first time the camera
   * is over Manhattan with the switch on (newYorkRange 'show': within tens of
   * km, low enough for buildings), draw it from there, stop drawing it
   * farther out, and free it far away.  Freed too when the switch, Earth's
   * Cesium layer or the widget goes (beforeRender, _fail).
   *
   * @param {object} body Earth's
   * @param {Array<number>} positionEcef Cesium's camera position this frame
   */
  _updateNewYork(body, positionEcef) {
    const range = newYorkRange(positionEcef, body.heightM)
    this._newYorkRange = range
    if (!this.newYork.enabled) {
      return
    }
    const nyc = this._newYork
    if (!nyc) {
      if (range === 'show') {
        this._loadNewYork(body)
      }
      return
    }
    if (range === 'free') {
      this._freeNewYork()
    } else if (nyc.status === 'ready') {
      nyc.city.setShown(range === 'show')
      nyc.city.update()
    }
  }


  /**
   * @param {object} body Earth's, ready
   */
  async _loadNewYork(body) {
    const nyc = {status: 'loading', city: null}
    this._newYork = nyc
    try {
      const {createNewYork} = await import('./newYorkGuest.js')
      const city = await createNewYork({
        Cesium: body.Cesium, netgl: body.netgl, widget: body.widget,
        guestBase: this.newYork.guestBase, shadows: this.newYork.shadows, lean: this.newYork.lean,
        cesiumShadow: body.guest?.core?.shadow,
      })
      if (this._newYork !== nyc) {
        // Freed while it loaded.
        city.dispose()
        return
      }
      nyc.city = city
      nyc.status = 'ready'
    } catch (err) {
      // Not retried this page: Earth's layer carries on without it.
      console.warn('[new york] the city failed to load; Earth\'s layer carries on without it', err)
      if (this._newYork === nyc) {
        nyc.status = 'error'
      }
    }
  }


  /** Stop and free the city, if it's loaded or loading, here or on Earth's guest page. */
  _freeNewYork() {
    const nyc = this._newYork
    this._newYork = null
    nyc?.city?.dispose()
    if (nyc?.remote) {
      this.bodies.earth?.receiver?.post({type: 'cesium:newYork', on: false})
    }
  }


  /**
   * Turn the New York switch on or off for the page (`?nyc=1` turns it on
   * at load); off stops and frees the city.
   *
   * @param {boolean} on
   */
  setNewYork(on) {
    this.newYork.enabled = on
    if (!on) {
      this._freeNewYork()
    }
    const store = this.ui.useStore?.getState()
    if (store?.setNewYorkOn && store.newYorkOn !== on) {
      store.setNewYorkOn(on)
    }
  }


  /**
   * A console diagnostic of the city on a real GPU (newYorkDebug.js; CESIUM.md,
   * "New York", found on a real GPU): `c.ui.layers.newYorkDebug()` watches
   * `seconds` of the app's frames, logs the report as JSON and returns it.
   *
   * @param {object} [options] {seconds}, default 10
   * @returns {Promise<object>}
   */
  async newYorkDebug(options) {
    const {runNewYorkDebug} = await import('./newYorkDebug.js')
    const report = await runNewYorkDebug(this, options)
    console.log(`[new york] debug: ${JSON.stringify(report)}`)
    return report
  }


  /**
   * Follow the store's switch (the layers control's toggle, the permalink's
   * `layers:nyc`).  `?nyc=1` turns it on in the store, once, on the first
   * frame with a store.  Without a store (tests, a page without the app's
   * chrome) the page's switch stands alone.
   *
   * @param {object} [store] The store's state this frame
   */
  _syncNewYork(store) {
    if (typeof store?.setNewYorkOn !== 'function') {
      return
    }
    if (this._newYorkFromUrl) {
      this._newYorkFromUrl = false
      if (this.newYork.enabled && store.newYorkOn !== true) {
        store.setNewYorkOn(true)
        return
      }
    }
    const on = store.newYorkOn === true
    if (on !== this.newYork.enabled) {
      this.setNewYork(on)
    }
  }


  /**
   * Publish for the layers control whether the city can show from here
   * (Earth's Cesium layer in use, the camera in the city's range: 'show') and
   * its load state, when either changes.  In use is active or warming: loaded
   * and wanted, its tiles for the view perhaps not in yet (on a slow GPU
   * that lasts; the city loads meanwhile and shows with the layer).
   *
   * @param {object} [store] The store's state this frame
   */
  _publishNewYork(store) {
    const isEarth = (a) => a.name === 'earth'
    const earthInUse = this.active.some(isEarth) || this.warming.some(isEarth)
    if (!earthInUse) {
      this._newYorkRange = null
    }
    if (typeof store?.setNewYorkState !== 'function') {
      return
    }
    const near = earthInUse && this._newYorkRange === 'show'
    const status = newYorkStatus(this._newYork)
    if (store.newYorkNear !== near || store.newYorkStatus !== status) {
      store.setNewYorkState({near, status})
    }
  }


  /**
   * New York's data credits (newYork.js NEW_YORK_CREDITS) in the credits
   * footer while the city is drawn: Earth's layer active, the camera in the
   * city's range and the city in.
   */
  _creditNewYork() {
    const drawn = newYorkDrawn(this._newYork, this.active.some((a) => a.name === 'earth'), this._newYorkRange)
    if (drawn === (this._newYorkCredited ?? false)) {
      return
    }
    this._newYorkCredited = drawn
    if (drawn) {
      // On arrival, then fading: OSMF's attribution guidelines allow it
      // after five seconds, reachable after (CESIUM.md, "Credits").
      addCredit(NEW_YORK_CREDIT_ID, NEW_YORK_CREDITS, {persistence: 'timed'})
    } else {
      removeCredit(NEW_YORK_CREDIT_ID)
    }
  }


  /**
   * Ask ion for a globe's detail imagery (Bing) once the camera is near
   * enough to need it, and not before: ion bills the imagery by sessions,
   * one for every viewer that requests it, and the bundled Blue Marble is
   * all the globe shows from afar (CESIUM.md, "Cesium ion sessions").  It is
   * requested once and kept for the page's life, under the altitude where a
   * base texel spans more than MAX_BASE_TEXEL_PX pixels (ionImagery.js).
   * (The terrain isn't deferred: see _createWidget.)
   *
   * @param {string} name
   * @param {object} body
   * @param {number} fovyRad The camera's vertical field of view, radians
   * @param {number} heightPx The canvas's height, CSS pixels
   */
  _requestIon(name, body, fovyRad, heightPx) {
    requestIon(body, name, fovyRad, heightPx)
  }


  /** @returns {number} The simulation date's month, 1-12 */
  _month() {
    const jd = this.time?.simTimeJulianDay()
    return jd === undefined ? new Date().getUTCMonth() + 1 : monthOfJulianDay(jd)
  }


  /**
   * @returns {{a: number, b: number, w: number}} The two months the
   *   simulation date falls between, and the share of the second
   *   (monthly.js); today's without a clock
   */
  _monthBlend() {
    const jd = this.time?.simTimeJulianDay() ?? ((Date.now() / 864e5) + 2440587.5)
    return monthBlendOfJulianDay(jd)
  }


  /**
   * Keep a body's months on the blend (season.js updateSeason).
   *
   * @param {object} body
   * @param {object} config
   * @param {number} [now] ms
   */
  _updateSeason(body, config, now) {
    updateSeason(body, config, this._monthBlend(), now)
  }


  /**
   * @param {string} name
   * @param {string} status
   */
  _publishStatus(name, status) {
    this.ui.useStore?.getState().setLayerStatus?.(name, status)
  }


  /**
   * @param {string} name
   * @param {object} err
   */
  _fail(name, err) {
    if (this.guests?.fallBack(name, err)) {
      return
    }
    if (this.bodies[name]?.status !== 'error') {
      console.error(`[cesium layer] ${name} failed; falling back to celestiary rendering`, err)
    }
    if (name === 'earth') {
      this._freeNewYork()
    }
    this.bodies[name]?.credits?.remove()
    this.bodies[name]?.iframe?.remove()
    this.bodies[name] = {status: 'error'}
    this._publishStatus(name, 'error')
    // Drop back to celestiary's rendering; the control shows the error.
    this.ui.useStore?.getState().setBodyLayer?.(name, 'default')
    if (this.active.some((a) => a.name === name)) {
      this._restore()
      this.active = this.active.filter((a) => a.name !== name)
      // Re-hides the remaining bodies' surfaces next frame.
      this._activeKey = null
      this._showCredits()
    }
  }
}


/**
 * The decode's scale from a body's Cesium frame (its imagery's linear
 * value × Lambert) into _sceneRT's units: DISPLAY_GAIN, as celestiary's own
 * surfaces, and the body's imagery against celestiary's texture (bodies.js
 * textureGain, imageryScale).
 *
 * @param {string} name
 * @returns {number}
 */
export function bodyGain(name) {
  const config = CESIUM_BODIES[name] ?? {}
  return DISPLAY_GAIN * (config.textureGain ?? 1) / (config.imageryScale ?? 1)
}


/**
 * How a body's Cesium frame encodes its linear light in 8 bits, for the
 * decode (HDR.md, "Cesium in the same units"): a tileset's shader
 * log-encodes it (sunlitShader), a globe sRGB-encodes it (the patched
 * globe.imagerySrgb).  A guest page before GUEST_VERSION 4 drew a globe's
 * imagery as stored × Lambert, unencoded, and is read so.
 *
 * @param {object} [config] The body's CESIUM_BODIES entry
 * @param {object} [body] The body's layer state (`remote`, `guestVersion`)
 * @returns {number} 0 linear, 1 log, 2 sRGB: the decode's uEncoding
 */
export function frameEncoding(config, body) {
  if (config?.ionTileset) {
    return 1
  }
  // Before its first status, a guest page is taken to be this one's.
  return body?.remote && (body.guestVersion ?? 4) < 4 ? 0 : 2
}


/**
 * @returns {object} The ShaderMaterial of the night lights' decode
 *   (_drawNightLights): the lights frame (the layer's values, sRGB-
 *   encoded, on black, opaque where the globe is) into _sceneRT, added,
 *   decoded, as emitted
 *   light in exposure units.  Each pixel's N·L comes from the view ray
 *   against the body's sphere, and the band from it as celestiary's surface
 *   shader has it, `smoothstep(-0.05, 0.05, -N·L)` (Planet.js), so the two
 *   sides of the swap light the same ground alike.
 */
function newLightsMaterial() {
  return new ShaderMaterial({
    uniforms: {
      tCesium: {value: null},
      uHdr: {value: 1},
      // nightLightRadiance() × the renderer's exposure.
      uGain: {value: 0},
      uSrgb: {value: 1},
      uProjectionInverse: {value: new Matrix4()},
      uCenter: {value: new Vector3()},
      uSun: {value: new Vector3(0, 0, -1)},
      uRadius: {value: 1},
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D tCesium;
      uniform float uHdr;
      uniform float uGain;
      uniform float uSrgb;
      uniform mat4 uProjectionInverse;
      uniform vec3 uCenter;
      uniform vec3 uSun;
      uniform float uRadius;
      varying vec2 vUv;
      ${NEUTRAL_GLSL}
      void main() {
        vec4 c = texture2D(tCesium, vUv);
        if (c.a < 0.5 / 255.0) discard;
        // The view ray's first hit on the body's sphere, or where it passes
        // nearest (a limb pixel of the ellipsoid, a ridge over the horizon).
        vec4 v = uProjectionInverse * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
        vec3 dir = normalize(v.xyz / v.w);
        float along = dot(uCenter, dir);
        float miss = dot(uCenter, uCenter) - along * along;
        float chord = sqrt(max(uRadius * uRadius - miss, 0.0));
        float t = along - chord;
        if (t < 0.0) t = along + chord;
        vec3 normal = normalize(dir * max(t, 0.0) - uCenter);
        float nightFactor = smoothstep(-${NIGHT_LIGHT_EDGE.toFixed(2)}, ${NIGHT_LIGHT_EDGE.toFixed(2)}, -dot(normal, uSun));
        vec3 lights = uSrgb > 0.5 ? sRGBTransferEOTF(c).rgb : c.rgb;
        vec3 rgb = min(lights * nightFactor * uGain, vec3(${HDR_MAX_VALUE.toFixed(1)}));
        if (uHdr < 0.5) {
          rgb = neutralToneMap(rgb);
        }
        gl_FragColor = vec4(rgb, 1.0);
      }`,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  })
}


/**
 * @returns {object} The ShaderMaterial of composite's decode pass: _cesiumRT
 *   (transparent black where Cesium drew nothing) into _sceneRT, scaled by
 *   the body's gain (bodyGain).
 */
function newDecodeMaterial() {
  return new ShaderMaterial({
    uniforms: {
      tCesium: {value: null},
      uHdr: {value: 1},
      uGain: {value: DISPLAY_GAIN},
      tDepth: {value: null},
      uDepth: {value: new Vector2()},
      uEncoding: {value: 2},
      uProjection: {value: new Matrix4()},
      uProjectionInverse: {value: new Matrix4()},
      uCenter: {value: new Vector3()},
      uSun: {value: new Vector3(0, 0, -1)},
      uRadius: {value: 1},
      uNightFloor: {value: 0},
      uKeepFloor: {value: 1},
      ...newGroundLightUniforms(),
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D tCesium;
      uniform float uHdr;
      uniform float uGain;
      uniform vec3 uCenter;
      uniform vec3 uSun;
      uniform float uRadius;
      uniform float uNightFloor;
      uniform float uKeepFloor;
      ${GROUND_LIGHT_GLSL}
      uniform sampler2D tDepth;
      uniform vec2 uDepth;
      uniform float uEncoding;
      uniform mat4 uProjection;
      uniform mat4 uProjectionInverse;
      varying vec2 vUv;
      ${NEUTRAL_GLSL}
      ${LOG_DECODE_GLSL}
      void main() {
        vec4 c = texture2D(tCesium, vUv);
        if (c.a < 0.5 / 255.0) discard;
        // Every body's frame: albedo × Lambert, opaque.  Into the HDR buffer scaled by the body's
        // gain; into the LDR fallback's display values, tone-mapped too.
        // A tileset's frame comes log-encoded (encoding.js), a globe's
        // sRGB-encoded (frameEncoding).
        vec3 lit = uEncoding > 1.5 ? sRGBTransferEOTF(c).rgb : uEncoding > 0.5 ? cesiumLogDecode(c.rgb) : c.rgb;
        vec4 v = uProjectionInverse * vec4(vUv * 2.0 - 1.0, -1.0, 1.0);
        vec3 dir = normalize(v.xyz / v.w);
        if (uGroundLightOn > 0.5 || uKeepFloor < 0.5) {
          // albedo × (floor + (1 − floor)·Lambert): the albedo by the sphere's Lambert.
          float along = dot(uCenter, dir);
          float t = along - sqrt(max(uRadius * uRadius - dot(uCenter, uCenter) + along * along, 0.0));
          float mu = dot(normalize(dir * max(t, 0.0) - uCenter), uSun);
          float lam = uNightFloor + (1.0 - uNightFloor) * max(mu, 0.0);
          vec3 albedo = lit / max(lam, uNightFloor > 0.0 ? uNightFloor : 0.005);
          // The Sun's share, (1 − floor) of Lambert's: whole where the floor goes.
          vec3 sunLit = max(lit - albedo * uNightFloor, 0.0) / (1.0 - uNightFloor * (1.0 - uKeepFloor));
          lit = albedo * uNightFloor * uKeepFloor + sunLit * groundSunT(0.0, mu) + albedo * groundSky(0.0, mu);
        }
        vec3 rgb = min(lit * uGain, vec3(${HDR_MAX_VALUE.toFixed(1)}));
        if (uHdr < 0.5) {
          rgb = neutralToneMap(rgb);
        }
        // Cesium's log depth to the distance along the ray, written while depthWrite is on (_decodeInto).
        float d = (exp2(texture2D(tDepth, vUv).r * uDepth.y) - 1.0 + uDepth.x) / max(-dir.z, 1e-6);
        vec4 clip = uProjection * vec4(dir * max(d, 1.0), 1.0);
        gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
        gl_FragColor = vec4(rgb, 1.0);
      }`,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    // Always passes: where Cesium's frame has a pixel, its stencil shell
    // already passed celestiary's depth (_blitDepth), so nothing celestiary
    // drew is nearer there.  A real test failed wherever a line or point
    // behind the body had written a depth nearer than the one decoded
    // (from space, the far plane), and drew it over the globe.  On only
    // so the depth can be written, for frames with Cesium's depth
    // (_decodeInto).
    depthTest: true,
    depthFunc: AlwaysDepth,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  })
}


/**
 * @param {Array<number>} a
 * @param {Array<number>} b
 * @returns {number}
 */
function dot3(a, b) {
  return (a[0] * b[0]) + (a[1] * b[1]) + (a[2] * b[2])
}


const STENCIL_REF = 1


/**
 * Whether Cesium's credits hold Bing's (its logo, which CreditDisplay shows
 * while Bing's tiles are drawn: BingMapsImageryProvider's credit, an image
 * titled "Bing Imagery").
 *
 * @param {?object} credits #cesium-credits
 * @returns {boolean}
 */
export function bingShown(credits) {
  return Boolean(credits?.querySelector?.(BING_LOGO_SELECTOR))
}


/** Bing's logo in Cesium's credits (index.css keeps it whole too). */
export const BING_LOGO_SELECTOR = 'img[title="Bing Imagery"]'
// Cesium's credits' entry in the credits footer (credits.js), and New York's.
const CESIUM_CREDIT_ID = 'cesium'
const NEW_YORK_CREDIT_ID = 'new-york'
// How long a frame waits for a guest page's frame of its view, ms, before
// it's drawn with the last one (CesiumLayers.awaitingGuests).
// Short, since a late frame is corrected to the camera rather than drawn
// where it was (RFC 0003 §4.6): 100 ms until the correction.
const GUEST_WAIT_MS = 30
// Its frame couldn't be corrected (no view and projection, a move too
// large for float32): 100 ms, the wait before the correction, since a frame
// drawn where it was shows the shell's edge uncovered near the ground.
const GUEST_WAIT_UNCORRECTED_MS = 100
// The page's own Cesium's near cap (pageNearCap): guestPages.js NEAR_SHARE.
const PAGE_NEAR_CAP = 0.02
// Smallest on-screen radius, in pixels, at which a body is drawn by Cesium:
// under a few pixels across, celestiary's own mesh shows the same.
const MIN_PIXEL_RADIUS = 2
// The night lights' frame is skipped when the brightest light it could add,
// in exposure units, is under this: what shows as half a screen step
// through the tone map and the screen's encoding (_lightsShow; screen.js).
const LIGHTS_DISPLAY_STEP = sceneOfScreen(0.5 * SCREEN_STEP)
// The crossfade from celestiary's surface to Cesium's, ms.
const FADE_MS = 1000
// Planet.newPlanet's LOD: the body's mesh, then a point, then nothing.
const PLANET_LOD_NAME = 'planet LOD'
// The lazily-added near shape of a Planet (Planet.nearShape).
const SURFACE_GROUP_NAME = 'planet surface and guides'


/**
 * The Cesium bodies to start loading when a body is targeted: the target
 * and its parent, since from the Moon or Phobos their planet is in view.
 *
 * @param {object} target A body's rotating node, with props.name and
 *   props.parent
 * @returns {Array<string>}
 */
export function preloadNames(target) {
  const props = target?.props
  return [props?.name, props?.parent].filter((name) => Object.hasOwn(CESIUM_BODIES, name ?? ''))
}


/**
 * How far out celestiary draws the body as a mesh rather than a point: the
 * distance at which its 'planet LOD' (Planet.newPlanet) swaps in the next
 * level, at INITIAL_FOV: callers scale the camera distance by `fovScale`.
 *
 * @param {object} node A body's rotating node
 * @returns {number} Metres from the body's centre; 0 if it has no such LOD
 */
export function meshRange(node) {
  const lod = node.parent
  if (!lod?.isLOD || lod.name !== PLANET_LOD_NAME || lod.levels[0]?.object !== node) {
    return 0
  }
  return lod.levels[1]?.distance ?? Infinity
}


/**
 * Draw a guest page's credits (credits.js) with this page's own elements.
 *
 * @param {HTMLElement} el The body's credits' element
 * @param {Array<{text?: string, href?: string, img?: string}>} items Sanitized
 */
export function showCredits(el, items) {
  el.replaceChildren()
  items.forEach((item, i) => {
    if (i > 0) {
      el.append(' \u2022 ')
    }
    let node
    if (item.img) {
      node = document.createElement('img')
      node.src = item.img
      node.alt = item.text ?? ''
      node.style.height = '1.6em'
      node.style.verticalAlign = 'middle'
    } else {
      node = document.createElement('span')
      node.textContent = item.text
    }
    if (item.href) {
      const a = document.createElement('a')
      a.href = item.href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.style.color = 'inherit'
      a.append(node)
      node = a
    }
    el.append(node)
  })
}
