import {
  CustomToneMapping,
  DepthStencilFormat,
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearSRGBColorSpace,
  SRGBColorSpace,
  Matrix3,
  Mesh,
  NeutralToneMapping,
  Object3D,
  OrthographicCamera,
  Quaternion,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  UnsignedByteType,
  UnsignedInt248Type,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import {DEFAULT_TONE_MAP_GLSL, newAtmospherePass} from './scene/atmos/Atmosphere'
import {atmosphereBody, atmosphereResolvable} from './scene/atmos/atmosphereBody.js'
import {setDrawingBuffer} from './scene/farPoint.js'
import {
  groundAlbedo, mieParams, ozoneParams, precomputeInScatter, precomputeInScatterMs, precomputeMultiScatter,
  precomputeStandIns, precomputeTransmittance,
} from './scene/atmos/AtmospherePrecompute'
import {groundAlbedoStale} from './scene/atmos/groundLight.js'
import CesiumLayers from './scene/cesium/CesiumLayers'
import {
  adaptMeterGain, approachExposure, arrivalGain, easeExposure, exposureAt, exposureRelative,
  LIMITING_MAGNITUDE, PHYSICAL_SKY_GAIN, STAR_MAX_SIZE_PX, SUN_DISC_RADIANCE, frameCanBeEmpty, galaxyGain, illuminanceRatio,
  limitingMagnitude, luminousDiscGain, meanLogLuminance, meteredGain, skyExposure, skyGain, starClipZ, starSprite,
  sunlitBodyCap, sunlitBodyGain, METER_GAIN_MAX,
} from './scene/exposure.js'
import TransitionScheduler from './scene/transition/TransitionScheduler.js'
import {bodyPreparer, overlayPreparer} from './scene/transition/bodyWarmup.js'
import {flightBoost, flightCompression, flightExposure, flightMode, flightSpanStops} from './scene/flightExposure.js'
import {clampEv, renderExposure} from './scene/evCompensation.js'
import {clampStarMag} from './scene/starMagnitude.js'
import {NAKED_EYE, clampField, instrumentFieldRange, instrumentStarGain} from './scene/observer/instrument.js'
import {extendedGain, s10Value} from './scene/eye.js'
import {SCREEN_STEP, sceneOfScreen} from './scene/screen.js'
import {STORE_SCALE} from './scene/galaxyModel.js'
import {absoluteUniforms, hdrSupported, installExposureOnlyToneMapping, sceneReferredUniform} from './scene/hdr.js'
import {AIRGLOW_COLOR, ZODIACAL_STORE, airglowOf, zodiacalBrightest} from './scene/nightSky.js'
import ZodiacalLight from './scene/ZodiacalLight.js'
import {AsyncReadback, MeterCadence, asyncReadbackSupported} from './scene/meterReadback.js'
import {raysAllHitSphere} from './scene/viewCache.js'
import {lunarHighlight} from './scene/lunarPhotometry.js'
import {declutterLabels, showAllLabels} from './scene/labelDeclutter.js'
import {styleLabels} from './scene/labelStyle.js'
import {ECLIPSED_DISC, eclipsedSky} from './scene/sun/eclipse.js'
import {perf} from './perf/perf.js'
import TouchSafeTrackballControls from './TouchSafeTrackballControls.js'
import {attachPointerDrag} from './dragControls'
import Fullscreen from '@pablo-mayrgundter/fullscreen.js/fullscreen.js'
import {
  ASTRO_UNIT_METER, CLOUD_LAYER, GALAXY_RADIUS_METER, INITIAL_FOV, OVERLAY_LAYER, SMALLEST_SIZE_METER,
  SUN_RADIUS_METER, targets,
} from './shared.js'
import {named} from './utils.js'
import {
  GROUND_CLEARANCE_M, asymptoticZoomDist, dynamicNear, fovTurnScale, groundRadius, homeBody, rotateScale,
} from './zoom.js'


/** */
// The metering target's size, pixels a side (_meter).
const METER_SIZE = 32
// How far from a body, in its radii, its airglow is drawn (_updateAtmUniforms).
const AIRGLOW_MAX_RADII = 20
// The galaxy's brightest, in exposure units at Earth's keyed exposure: its
// bulge face-on from outside is 6e-8, the band from inside 2e-8; with room
// (_updateNightSkyShown).
const GALAXY_BRIGHTEST = 1e-6
// Half a step of the screen, in exposure units (through the tone map and
// sRGB's encoding: 0.0049; 0.018 through the tone map alone, before the
// screen was encoded): under it the night sky's light isn't drawn
// (_updateNightSkyShown).
const NIGHT_SKY_SKIP_VALUE = sceneOfScreen(0.5 * SCREEN_STEP)
// Under a frame cap, a frame this early is still drawn, ms: the display's
// intervals jitter, and a 60 Hz frame at 33.2 ms shouldn't wait for 50.
const FRAME_CAP_SLACK_MS = 2
// A hidden canvas's opacity: under a display step (0.001 of 255 rounds to
// 0), but not 0, which a compositor may take as not drawn at all, and then
// the exposure meter's reads, fenced on the GPU, may not finish until it
// shows: the homepage waits for the meter to settle on its first view
// before it shows (Celestiary._homeSettled).
const HIDDEN_CANVAS_OPACITY = '0.001'


// The bodies the meter's sunlit-body anchor takes (_sunlitBodies): a
// spacecraft filling the frame is a sunlit surface as a planet is.
const SUNLIT_TYPES = new Set(['planet', 'moon', 'spacecraft'])


/** The near plane in a seat (Scene.rideSeat), metres: the parts round it are a metre off. */
const SEAT_NEAR_M = 0.3
/** A zoom that moves the camera this much of its distance, relative, leaves a seat. */
const SEAT_ZOOM_LEAVES = 1e-9


/** @param {?object} tables Atmosphere tables (ThreeUi._stepAtmTables) to free */
function disposeTables(tables) {
  for (const key of ['transmittance', 'inScatter', 'multiScatter', 'inScatterMs']) {
    tables?.[key]?.dispose()
  }
}


export default class ThreeUi {
  /** */
  constructor(container, animationCb, backgroundColor, renderer) {
    if (typeof container === 'string') {
      this.container = document.getElementById(container)
    } else if (typeof container === 'object') {
      this.container = container
    } else {
      throw new Error(`Given container must be DOM ID or element: ${container}`)
    }
    this.threeContainer = document.createElement('div')
    this.threeContainer.style.width = this.container.offsetWidth
    this.threeContainer.style.height = this.container.offsetHeight
    this.container.appendChild(this.threeContainer)
    this.scene = new Scene
    this.animationCb = animationCb || null
    this.width = this.threeContainer.offsetWidth
    this.height = this.threeContainer.offsetHeight
    const aspect = this.width / this.height
    this.camera = new PerspectiveCamera(INITIAL_FOV, aspect, 1e-1, 1e3) // Scene's near&far set by Celestiary
    this.camera.platform = named(new Object3D, 'CameraPlatform')
    this.camera.platform.add(this.camera)

    // A renderer handed in (a guest page's, on a recording context: js/sky/)
    // is set up as our own would be.
    this.renderer = renderer ?
      this.configureRenderer(renderer, backgroundColor || 0x000000) :
      this.initRenderer(this.threeContainer, backgroundColor || 0x000000)
    // One HDR pipeline (js/scene/HDR.md): the scene renders into a linear,
    // half-float _sceneRT in exposure units (tone-mapped by exposure only),
    // and the atmosphere pass tone-maps once, with PBR Neutral, last.
    // Without float render targets, the old LDR order.
    this.hdr = hdrSupported(this.renderer)
    if (this.hdr) {
      installExposureOnlyToneMapping()
      this.renderer.toneMapping = CustomToneMapping
    }
    // Post-process atmosphere pass
    this._sceneRT = this._makeSceneRT()
    this._atmScene = new Scene()
    this._atmCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this._atmMesh = newAtmospherePass()
    this._atmMesh.material.uniforms.uHdr.value = this.hdr ? 1 : 0
    // The final tone map: PBR Neutral, or another for diagnosis
    // (`?tonemap=aces`, or the performance panel's control; toneMaps.js).
    this.toneMap = 'neutral'
    const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
    const toneMapParam = params.get('tonemap')
    if (toneMapParam && toneMapParam !== 'neutral') {
      this.setToneMap(toneMapParam)
    }
    // And the output colour space: sRGB, or `?colorspace=linear` to see the
    // frame unencoded, for diagnosis.
    if (params.get('colorspace') === 'linear') {
      this.setOutputColorSpace(LinearSRGBColorSpace)
    }
    // And a sky gain in place of the body's (`?skygain=4.71`, the physical;
    // the performance panel's; composition.md, "Per-body data").
    this.skyGainOverride = null
    this.setSkyGain(params.get('skygain'))
    this._atmScene.add(this._atmMesh)
    this._pWorldAtm = new Vector3()
    this._camWorldAtm = new Vector3()
    this._lastAtmPlanet = null
    // Target-keyed exposure (_updateExposure).
    this._exposureGoal = exposureAt(ASTRO_UNIT_METER)
    this._lastExposureMs = null
    // The metered gain over it (_meter), its goal, and the gain the frame
    // renders with (_updateExposure).
    this._meterGain = 1
    this._meterGainGoal = 1
    this._renderedGain = 1
    // A travel to a body, which the exposure follows (approach), and the
    // exposure the frame would have without it.
    this._approach = null
    this._liveExposure = null
    // Scene changes with a lifecycle (design/Transitions.md): a travel's
    // destination prepared on the way (approach begins one).
    this.transitions = new TransitionScheduler()
    this.transitions.addPreparer(bodyPreparer(this, () => this.sceneManager?.objects,
        () => this.sceneManager?.overlayOn?.('p') ?? true))
    this.transitions.addPreparer(overlayPreparer(this, () => this.sceneManager?.overlayNodesOn?.()))
    this.transitions.addPreparer((transition, {body}) => {
      const task = this.atmosphereTables(body)
      if (task) {
        transition.add(task)
      }
    })
    // How a flight from the homepage adapts (flightExposure.js:
    // `?flightExposure=fast|over|eye`).
    this.flightMode = flightMode(params.get('flightExposure'))
    // Which frames the meter samples (meterReadback.js).
    this._meterCadence = new MeterCadence()
    // How many readings the meter has taken: one after a view changes says
    // the meter has seen it (Celestiary._homeSettled).
    this.meterReadings = 0
    // The user's exposure compensation, stops (setExposureCompensation).
    this._evStops = 0
    // The observer (observer/instrument.js): the user's (setObserver: the
    // naked eye, dark adapted, or a camera), or the instrument an app sets
    // while it runs (setInstrument), which overrides it.  What the star
    // field and the Sun's glare take from it go to the shaders through
    // hdr.js absoluteUniforms, once here (the field's magnification is the
    // camera's, each frame in the shader).
    this.observer = NAKED_EYE
    this._appInstrument = null
    this.instrument = NAKED_EYE
    // Whether the instrument's field range holds the field (setFieldLimit).
    this.fieldLimit = true
    this._setObserverUniforms()
    // The stars' setting, magnitudes over the instrument's limit (setStarMagnitudeOffset).
    this._starMag = 0
    this._exposureBodyPos = new Vector3()
    this._exposureSunPos = new Vector3()
    this._transmittanceRT = null
    this._inScatterRT = null
    // Optional Cesium rendering of nearby bodies; see CESIUM.md.
    this.layers = new CesiumLayers(this)
    // Frames held for a Cesium guest's, and the time they waited (_drawFrame).
    this.guestWait = {frames: 0, ms: 0}
    // The camera's pose a held frame's scene was drawn with, and the live
    // pose input moved it to during the hold (_drawFrame).
    this._heldPose = {position: new Vector3(), quaternion: new Quaternion()}
    this._livePose = {position: new Vector3(), quaternion: new Quaternion()}
    this.initControls(this.camera)
    this.fs = new Fullscreen(this.container, () => this.onResize())
    window.addEventListener('resize', () => {
      if (this.fs.isFullscreen()) {
        this.onResize()
      }
    })
    this.onResize()
    this.scene.add(this.camera.platform)
    window.scene = this.scene
    window.camera = this.camera
    // Adapted from https://threejs.org/docs/#api/en/core/Raycaster
    this.clickCbs = []
    this.dblClickCbs = []
    this.mouse = new Vector2
    this.clicked = false
    this.useStore = undefined // TODO(pablo): passed into and set in Scene
    this._zoomEye = new Vector3() // pre-allocated for asymptotic zoom correction

    // VR
    // TODO: clean up VR Button container or find better one from three.js.
    /*
      this.renderer.xr.enabled = true;
      const {vrButtonContainer, controller, controllerGrip} = initVR(this.renderer);
      this.container.appendChild(vrButtonContainer);
      this.scene.add(controllerGrip);
    */

    // The render panel's controls (perf/RenderPanel.js): built on first
    // toggle, so startup and the tests never touch the DOM for it, and the
    // element holding it.  See togglePerfPanel.
    this._renderPanel = null
    this._perfRoot = null
    this._perfPanelLoading = null
    this._perfVisible = false
    // Whether the canvas has drawn its first frame (initRenderer, renderLoop),
    // and whether its owner shows it (holdCanvas).
    this._firstFrameDrawn = false
    this._canvasHeld = false
    // What the label declutter did last frame (_declutterLabels).
    this._labelSize = new Vector2()
    this.labelStats = null

    this._arrowKeys = {up: false, down: false, left: false, right: false}
    this._savedCamQuat = new Quaternion() // preserved across controls.update()
    this.onCameraChange = null // set by Celestiary to schedule permalink updates
    this._initArrowKeys()
    attachPointerDrag(this.threeContainer, this.camera, {
      onChange: () => this.onCameraChange?.(),
      // useStore and Shared.targets are populated by Celestiary after
      // ThreeUI construction; both accessors run lazily at pointerdown.
      getDragMode: () => this.useStore?.getState().dragMode,
      getOrbitScale: () => this.orbitScale(),
      getPivot: () => this.controls?.target ?? null,
      getTurnScale: () => fovTurnScale(this.camera.fov),
      onClick: (e) => this._fireClickCbs(e),
      onDblClick: (e) => this._fireDblClickCbs(e),
    })

    // ?perf=1 only (js/perf, DESIGN.md "Perf overlay"); otherwise nothing.
    perf.install(this)
    // A frame cap (setFrameCap): the least interval between frames, ms, or
    // 0 for none; and when the last one was drawn.
    this._frameIntervalMs = 0
    this._lastFrameMs = null
    this.renderer.setAnimationLoop((time) => {
      if (this._frameIntervalMs > 0 && this._lastFrameMs !== null &&
          time - this._lastFrameMs < this._frameIntervalMs - FRAME_CAP_SLACK_MS) {
        return
      }
      this._lastFrameMs = time
      this.renderLoop(time)
    })
  }


  /**
   * Hold the frame rate to at most this, or lift the cap: the homepage's
   * tour runs at 30 fps (Celestiary._homeCost).  A frame the display offers
   * early is skipped, so on a 60 Hz display every other one is drawn.
   *
   * @param {?number} fps Frames a second, or null for none
   */
  setFrameCap(fps) {
    this._frameIntervalMs = fps > 0 ? 1000 / fps : 0
  }


  /**
   * @returns {WebGLRenderTarget} with a depth-stencil texture.  The atmosphere
   * pass samples its depth; Cesium layers (CESIUM.md) copy it.
   * DEPTH24_STENCIL8: the same 24-bit depth the previous DEPTH_COMPONENT24
   * texture had.  Colour: half-float, linear, in exposure units (HDR.md), or
   * 8-bit display values in the LDR fallback.
   */
  _makeSceneRT() {
    const rt = new WebGLRenderTarget(this.width, this.height, {
      stencilBuffer: true,
      type: this.hdr ? HalfFloatType : UnsignedByteType,
    })
    rt.depthTexture = new DepthTexture()
    rt.depthTexture.format = DepthStencilFormat
    rt.depthTexture.type = UnsignedInt248Type
    // Three.js only applies tone mapping when _currentRenderTarget is null
    // (screen) or isXRRenderTarget.  Tag ours so lit materials get the scene
    // pass's tone mapping: exposure only (HDR), or PBR Neutral into [0, 1]
    // (LDR fallback).
    rt.isXRRenderTarget = true
    rt.texture.colorSpace = LinearSRGBColorSpace
    return rt
  }


  /**
   * Keep the canvas hidden past its first frame, until showCanvas: the
   * first load shows the scene when it's in (Celestiary's reveal), not as
   * it loads.  It still renders: the exposure meter adapts meanwhile.
   */
  holdCanvas() {
    this._canvasHeld = true
  }


  /**
   * Show the canvas.
   *
   * @param {number} [fadeMs] Over this long, from black; at once if 0
   */
  showCanvas(fadeMs = 0) {
    const style = this.renderer.domElement?.style
    if (!style) {
      return
    }
    style.transition = fadeMs > 0 ? `opacity ${fadeMs}ms ease-in-out` : ''
    style.opacity = ''
  }


  /**
   * Fade the canvas to black (showCanvas brings it back): a cut between
   * views, the homepage's tour looping.  It still renders.
   *
   * @param {number} [fadeMs] Over this long; at once if 0
   */
  dimCanvas(fadeMs = 0) {
    const style = this.renderer.domElement?.style
    if (!style) {
      return
    }
    style.transition = fadeMs > 0 ? `opacity ${fadeMs}ms ease-in-out` : ''
    style.opacity = HIDDEN_CANVAS_OPACITY
  }


  /** Sets camera near and far to deimos and local star cluster. */
  configLargeScene() {
    this.camera.near = SMALLEST_SIZE_METER
    // Far must comfortably enclose the procedural Milky Way (galaxy radius +
    // a healthy navigation buffer for viewing it from outside).  The galaxy
    // shader pins its z to the far plane so it never z-fights nearer geometry,
    // so the precision crush at this far/near ratio is harmless for it; the
    // depth-writing objects (planets, sun) are always orders of magnitude
    // closer where precision is fine.
    this.camera.far = GALAXY_RADIUS_METER * 6
    this.camera.updateProjectionMatrix()

    // This is a bit of a hack.  Starting the camera away from center so there's
    // less obvious jumping around, e.g. seeing inside of sun.
    this.camera.position.z = SUN_RADIUS_METER * 1e3
  }


  /** */
  addClickCb(clickCb) {
    this.clickCbs.push(clickCb)
  }


  /** */
  addDblClickCb(cb) {
    this.dblClickCbs.push(cb)
  }


  /**
   * Dispatch a real click (no-drag pointerup) to every registered callback.
   * The original mouse-coords plumbing is dead; clickCbs receive the raw
   * pointer event so handlers can read clientX/clientY directly.
   *
   * @param {PointerEvent} e
   */
  _fireClickCbs(e) {
    for (const cb of this.clickCbs) {
      cb(e)
    }
  }


  /** @param {PointerEvent} e */
  _fireDblClickCbs(e) {
    for (const cb of this.dblClickCbs) {
      cb(e)
    }
  }


  /** @returns {WebGLRenderer} */
  initRenderer(container, backgroundColor) {
    const canvas = document.createElement('canvas')
    // Hidden until its first frame is drawn (renderLoop): nothing between
    // the page's first paint and the scene's (public/index.html).
    canvas.style.opacity = HIDDEN_CANVAS_OPACITY
    const ctx = canvas.getContext('webgl2')
    container.appendChild(canvas)
    const renderer = new WebGLRenderer({canvas: canvas, context: ctx, antialias: true})
    return this.configureRenderer(renderer, backgroundColor)
  }


  /**
   * Tone mapping, exposure, colour space, clear colour and size: our
   * renderer's settings, on ours or one handed in.
   *
   * @param {WebGLRenderer} renderer
   * @param {number} backgroundColor
   * @returns {WebGLRenderer}
   */
  configureRenderer(renderer, backgroundColor) {
    // No idea about this.. just like the way it looks.
    // renderer.toneMapping = AgXToneMapping
    // renderer.toneMapping = ACESFilmicToneMapping
    // renderer.toneMapping = LinearToneMapping
    renderer.toneMapping = NeutralToneMapping
    // renderer.toneMapping = NoToneMapping
    // renderer.toneMapping = ReinhardToneMapping
    // renderer.toneMapping = CustomToneMapping
    // ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    //   'vec3 CustomToneMapping( vec3 color ) { return color; }',
    //   CUSTOM_TONE_FRAG_GLSL
    // )
    // As for a body 1 AU from the Sun until one is targeted; see
    // _updateExposure.
    renderer.toneMappingExposure = exposureAt(ASTRO_UNIT_METER)
    // sRGB to the screen (HDR.md, "Colour spaces"): the atmosphere pass
    // encodes the frame itself (its encodeOut), and three's materials drawn
    // to the screen after it (the overlay pass) by three's colorspace_fragment.
    renderer.outputColorSpace = SRGBColorSpace
    this.width = this.container.offsetWidth
    this.height = this.container.offsetHeight
    renderer.setClearColor(backgroundColor, 1)
    renderer.setSize(this.width, this.height)
    renderer.sortObjects = true
    renderer.autoClear = true
    // Shadows
    // renderer.shadowMap.enabled = true
    // renderer.shadowMap.type = PCFSoftShadowMap
    return renderer
  }


  /** */
  initControls(camera) {
    // TrackballControls, its touch bookkeeping fixed (TouchSafeTrackballControls).
    const controls = new TouchSafeTrackballControls(camera, this.threeContainer)
    // Rotation speed is changed in scene.js depending on target
    // type: faster for sun, slow for planets.
    controls.noZoom = false
    controls.noPan = true // we own all mouse drag (plain = free look, option = orbit)
    controls.noRotate = true // we own all rotation
    controls.staticMoving = true
    controls.dynamicDampingFactor = 0.3
    // controls.rotateSpeed = 1
    controls.zoomSpeed = 1e1
    // What the zoom and the orbit drag turn about, in the platform's frame:
    // its origin, the body the camera rides, but the target when the camera
    // has been left behind in the frame above (_updatePivot).
    this._pivot = new Vector3()
    controls.target = this._pivot
    this.controls = controls
  }


  /** */
  onResize() {
    // https://threejsfundamentals.org/threejs/lessons/threejs-responsive.html
    // The container's size, which its owner keeps (Celestiary._layout: the
    // window less the widgets dock and sheet).  Not the window's, even when
    // the container started out filling it, or the canvas runs under them.
    const width = this.container.offsetWidth
    const height = this.container.offsetHeight
    // Kept for what's laid out at the canvas's size: the Cesium layers'
    // view (CesiumLayers._viewOf's size and field), which a stale size had
    // Cesium render at the first layout's aspect, stretched onto this one.
    this.width = width
    this.height = height
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
    this._sceneRT.setSize(width, height)
    // The planets' meshes reach to where their discs are the far point's
    // size on this canvas (farPoint.js meshReach).
    setDrawingBuffer(height * this.renderer.getPixelRatio(), this.renderer.getPixelRatio())
    this.controls.handleResize()
    // The pixel limit is in the canvas's pixels (fieldRange).  Optional:
    // ThreeUI.resize.test.js resizes a bare object.
    if (this.fieldRange?.()) {
      this.setFov(this.camera.fov)
    }
  }


  /**
   * The field of view, degrees, vertical: held to the active instrument's
   * range while its limit is on (fieldRange), so the field keys and a
   * link's `fov=` stop at the instrument's widest field and its pixel
   * limit.
   *
   * @param {number} fov
   */
  setFov(fov) {
    this.camera.fov = clampField(fov, this.fieldRange())
    this.camera.updateProjectionMatrix()
    this.onCameraChange?.()
  }


  /**
   * The active instrument's field range on this canvas (observer/instrument.js
   * instrumentFieldRange), while its limit is on.
   *
   * @returns {?{minDeg: number, maxDeg: number}} null with no limit
   */
  fieldRange() {
    return this.fieldLimit ? instrumentFieldRange(this.instrument, this.renderer?.domElement?.height || this.height) : null
  }


  /**
   * Make an instrument the observer (HDR.md, "The instrument"): an app's,
   * while it runs (the Rubin app's RUBIN), or, with null, the user's
   * observer again (setObserver).  The star field's numbers and the Sun's
   * glare follow it, and the field is held to its range.
   *
   * @param {?object} instrument An Instrument; null for the user's observer
   */
  setInstrument(instrument) {
    this._appInstrument = instrument ?? null
    this._applyInstrument()
  }


  /**
   * The user's observer (the Observer setting, `K` in a link's `s=`):
   * the naked eye, or a camera, whose veil round the Sun is a lens's
   * (Sun.md, "Glare").  It is the observer whenever no app has set its
   * own instrument (setInstrument), and again once that app stops.
   *
   * @param {?object} instrument An Instrument; null for NAKED_EYE
   */
  setObserver(instrument) {
    this.observer = instrument ?? NAKED_EYE
    this._applyInstrument()
  }


  /** The app's instrument, or the user's observer: its numbers to the shaders. */
  _applyInstrument() {
    this.instrument = this._appInstrument ?? this.observer ?? NAKED_EYE
    this._setObserverUniforms()
    this.setStarGain(instrumentStarGain(this.instrument, this._starMag))
    this.setFov(this.camera.fov)
  }


  /**
   * @param {boolean} on Whether the instrument's field range holds the
   *   field (the Rubin app's "Rubin's optics"); off, the field is free
   */
  setFieldLimit(on) {
    this.fieldLimit = on !== false
    this.setFov(this.camera.fov)
  }


  /** */
  multFov(factor) {
    // TODO(pablo): narrowing very far leads to overflow in the float
    // values, such that zooming out cannot return exactly to 45
    // degrees.
    const newFov = this.camera.fov * factor
    if (newFov >= 180) {
      return
    }
    this.setFov(newFov)
  }


  /** */
  resetFov() {
    this.setFov(INITIAL_FOV)
  }


  /** */
  setAnimation(animationCb) {
    this.animationCb = animationCb
  }


  /** */
  renderLoop(time) {
    // A frame held for a Cesium guest's (CesiumLayers.awaitingGuests): drawn
    // once the guest's frame for its view is in (resumeFrame), or on the
    // first loop after the wait runs out.
    if (this._frameHeld) {
      if (!this.layers.awaitingGuests()) {
        this._drawFrame()
      }
      return
    }
    this._frameRenderPanel = this._perfVisible ? this._renderPanel : null
    perf.frameBegin()
    perf.begin('update')
    this.camera.updateMatrixWorld()
    if (this.clicked) {
      for (const i in this.clickCbs) {
        if (Object.prototype.hasOwnProperty.call(this.clickCbs, i)) {
          const clickCb = this.clickCbs[i]
          clickCb(this.mouse)
        }
      }
      this.clicked = false
    }
    this._updatePivot()
    const distBefore = this.camera.position.distanceTo(this.controls.target)
    this._savedCamQuat.copy(this.camera.quaternion)
    this.controls.update()
    // Parenting tracks the target; suppress the lookAt that controls.update()
    // applies so arrow keys, mouse drag, and tweens own orientation.
    this.camera.quaternion.copy(this._savedCamQuat)
    this._applyAsymptoticZoom(distBefore)
    if (this.animationCb) {
      this.animationCb(this.scene, this)
    }
    // Order matters: tween then arrow keys then render, so arrow keys always win
    if (targets.tween !== null) {
      if (!targets.tween.update()) {
        if (targets.tweenNextFn) {
          targets.tween = targets.tweenNextFn()
          targets.tweenNextFn = null
        } else {
          targets.tween = null
          this.onCameraChange?.()
        }
      }
    }
    this._applyCameraArrowKeys()
    // After everything that moves the camera (controls, tweens, keys).
    this._keepAboveGround()
    // AR mode (when active) owns camera.quaternion absolutely.  Run last so
    // anything else's writes are overwritten.  Set by Celestiary.enterAR
    // through this.arController; null when AR is inactive (the common case).
    if (this.arController && this.arController.isActive()) {
      this.arController.updateFrame()
    }
    perf.end('update')
    // A travel's preparation, a few steps a frame (design/Transitions.md).
    perf.begin('transition')
    this.transitions?.tick()
    perf.end('transition')
    // Render scene to RT, then composite atmosphere fullscreen pass to screen.
    // An active Cesium layer hides the body's own surface before the scene
    // render and composites Cesium's globe into the RT after it.
    this._updateExposure()
    this._updateNightSkyShown()
    this.layers.beforeRender(targets.obj)
    this.renderer.setRenderTarget(this._sceneRT)
    // Display-referred materials (stars, lines, labels) write the values the
    // final tone map gives back unchanged (hdr.js sceneReferred).
    sceneReferredUniform.value = this.hdr ? 1 : 0
    perf.begin('scene')
    this.renderer.render(this.scene, this.camera)
    perf.end('scene')
    // Lockstep with a Cesium guest on another page (design/CesiumGuest.md):
    // beforeRender sent it this frame's view, and its frame is needed only
    // from the composite on, so the frame waits here, after the scene's
    // render, which a guest on another site's process overlaps.
    if (this.layers.awaitingGuests()) {
      this._frameHeld = true
      this._heldAt = performance.now()
      this._heldPose.position.copy(this.camera.position)
      this._heldPose.quaternion.copy(this.camera.quaternion)
      // The wait is its own line in ?perf=1, not 'other': the thread is
      // idle through it, a message resumes it (perf/passes.js 'hold').
      perf.begin('hold')
      return
    }
    this._drawFrame()
  }


  /** A held frame, now that its guests' frames are in. */
  resumeFrame() {
    if (this._frameHeld && !this.layers.awaitingGuests()) {
      this._drawFrame()
    }
  }


  /**
   * The frame's drawing from the Cesium composite on, into the scene's
   * render (renderLoop) and then to the screen.
   */
  _drawFrame() {
    // A held frame finishes with the pose its scene was drawn with.  A drag
    // moves the camera in its pointermove handler (dragControls.js), which
    // can run during the hold; the composite and the cloud shell then drew
    // for the new pose and the scene for the old, and the guest's frame for
    // the view it was posted: the ground slid under the clouds while the
    // globe turned, with ?cesium=iframe only (design/CesiumGuest.md).  The
    // live pose comes back after, for the next frame.
    let moved = false
    if (this._frameHeld) {
      perf.end('hold')
      // How long frames waited for a guest's (design/CesiumGuest.md).
      const waited = performance.now() - this._heldAt
      this.guestWait.frames++
      this.guestWait.ms += waited
      this.layers.noteWait?.(waited)
      const cam = this.camera
      moved = !cam.position.equals(this._heldPose.position) || !cam.quaternion.equals(this._heldPose.quaternion)
      if (moved) {
        this._livePose.position.copy(cam.position)
        this._livePose.quaternion.copy(cam.quaternion)
        cam.position.copy(this._heldPose.position)
        cam.quaternion.copy(this._heldPose.quaternion)
        cam.updateMatrixWorld()
        this.guestWait.moved = (this.guestWait.moved ?? 0) + 1
      }
    }
    this._frameHeld = false
    // A held frame resumes in another task: _sceneRT again, whatever was
    // bound since.
    this.renderer.setRenderTarget(this._sceneRT)
    perf.begin('cesium')
    this.layers.composite()
    perf.end('cesium')
    // Before the clouds: the volumetric clouds light themselves by this
    // body's atmosphere tables and sky exposure, which this picks.
    this._updateAtmUniforms()
    if (perf.begin('clouds')) {
      this._drawClouds()
      perf.end('clouds')
    } else {
      this._setCloudComposite(null)
    }
    this.renderer.setRenderTarget(null)
    perf.begin('nightsky')
    this._updateNightSky()
    perf.end('nightsky')
    perf.begin('atmosphere')
    perf.gate('atmosphere', this._atmMesh.material.uniforms.uAtmEnabled)
    this.renderer.render(this._atmScene, this._atmCamera)
    perf.end('atmosphere')
    if (perf.begin('meter')) {
      this._meter()
      perf.end('meter')
    }
    // Which labels would touch, with this frame's matrices, before they're drawn.
    if (perf.begin('labels')) {
      this._declutterLabels()
      perf.end('labels')
    } else {
      showAllLabels(this.scene)
    }
    // Labels last, over the atmosphere: the scene again, overlay layer
    // only, depth-tested against the scene depth the atmosphere pass wrote.
    // After the tone map, so as display values.
    sceneReferredUniform.value = 0
    const autoClear = this.renderer.autoClear
    this.renderer.autoClear = false
    this.camera.layers.set(OVERLAY_LAYER)
    if (perf.begin('overlay')) {
      this.renderer.render(this.scene, this.camera)
      perf.end('overlay')
    }
    this.camera.layers.set(0)
    this.renderer.autoClear = autoClear
    if (!this._firstFrameDrawn) {
      // Shown with its first frame, presented with it (initRenderer), unless
      // its owner shows it (holdCanvas).
      this._firstFrameDrawn = true
      if (!this._canvasHeld) {
        this.showCanvas()
      }
    }
    if (moved) {
      this.camera.position.copy(this._livePose.position)
      this.camera.quaternion.copy(this._livePose.quaternion)
      this.camera.updateMatrixWorld()
    }
    perf.frameEnd()
    this._frameRenderPanel?.frameEnd()
  }


  /**
   * Hide the labels (bodies' names, places') that would overlap a more
   * important one (labelDeclutter.js; DESIGN.md, "Declutter").  Each frame,
   * after the scene has been drawn, so the world matrices are this frame's.
   */
  _declutterLabels() {
    // The bodies' and places' names sized first, so the declutter sees each
    // at its size (labelStyle.js).
    styleLabels(this.scene, this.camera)
    this.renderer.getSize(this._labelSize)
    this.labelStats = declutterLabels(this.scene, this.camera,
        {left: 0, top: 0, width: this._labelSize.x, height: this._labelSize.y},
        {pixelRatio: this.renderer.getPixelRatio(), current: targets})
  }


  /**
   * Earth's cloud shell (CLOUD_LAYER), into the scene buffer after the
   * Cesium composite, so over both sides of the swap, and before the
   * atmosphere pass, which hazes it with the ground under it (Planet.md,
   * "Clouds").  Depth-tested against the scene's depth, which by now holds
   * the ground (celestiary's sphere, or Cesium's ground sphere or terrain).
   */
  _drawClouds() {
    const autoClear = this.renderer.autoClear
    this.renderer.autoClear = false
    this.renderer.setRenderTarget(this._sceneRT)
    this.camera.layers.set(CLOUD_LAYER)
    this.renderer.render(this.scene, this.camera)
    this.camera.layers.set(0)
    this.renderer.autoClear = autoClear
    this._drawCloudVolume()
  }


  /**
   * The volumetric clouds up close (CloudVolume.js; atmos/clouds.md): the
   * march into its own target for the body whose air the atmosphere pass
   * draws (its tables light the clouds), when the camera is down in the
   * far-field band; the pass then composites them in the air (CLOUDS).
   * Nothing from higher up, in the LDR fallback, or with the pass off.
   */
  _drawCloudVolume() {
    const body = this._lastAtmPlanet
    const volume = body?.clouds?.userData?.volume
    const u = this._atmMesh.material.uniforms
    // Nothing while the shell is off (the clouds toggled off, Scene.toggleClouds).
    if (!volume || !body.clouds.visible || !this.hdr || !this._transmittanceRT || u.uAtmEnabled.value < 0.5) {
      this._setCloudComposite(null)
      return
    }
    this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
    if (this._worldGroup) {
      this._worldGroup.getWorldPosition(this._exposureSunPos)
    } else {
      this._exposureSunPos.set(0, 0, 0)
    }
    this._setCloudComposite(volume.render({
      renderer: this.renderer,
      camera: this.camera,
      node: body,
      sceneRT: this._sceneRT,
      atmosphere: {atmos: body.props.atmosphere, transmittance: this._transmittanceRT, multiScatter: this._multiScatterRT},
      sunWorld: this._exposureSunPos,
    }))
  }


  /**
   * Hand the atmosphere pass this frame's volumetric clouds, or none: its
   * CLOUDS code is compiled in only while there are some.
   *
   * @param {{clouds: object, data: object}|null} drawn CloudVolume.render's
   */
  _setCloudComposite(drawn) {
    const mat = this._atmMesh.material
    const u = mat.uniforms
    const on = drawn ? 1 : 0
    if (mat.defines && mat.defines.CLOUDS !== on) {
      mat.defines.CLOUDS = on
      mat.needsUpdate = true
    }
    u.tClouds.value = drawn?.clouds ?? null
    u.tCloudData.value = drawn?.data ?? null
    u.uCloudSize.value.set(drawn?.width ?? 1, drawn?.height ?? 1)
    // The cloud's radiance per unit of the Sun's irradiance, to exposure
    // units: the irradiance times the exposure (uSkyExposure carries it
    // over π·DISPLAY_GAIN; HDR.md, "The sky in exposure units").
    u.uCloudExposure.value = drawn ? u.uSkyExposure.value * PHYSICAL_SKY_GAIN : 0
  }


  /** @returns {boolean} whether the performance panel is showing. */
  isPerfPanelVisible() {
    return this._perfVisible
  }


  /**
   * Set the final tone map (toneMaps.js): PBR Neutral, the app's, or another
   * for diagnosis.  Only the atmosphere pass's last step changes; the scene
   * pass stays exposure-only.  The other operators load with the first ask
   * for one (a dynamic import, out of the first load), and the pass
   * recompiles once then.
   *
   * @param {string} key A toneMaps.js TONE_MAP_IDS key; an unknown one is ignored
   * @returns {Promise<string>} The tone map once it is applied
   */
  async setToneMap(key) {
    const material = this._atmMesh.material
    if (key === 'neutral' && !material.uniforms.uToneMap) {
      this.toneMap = key
      return key
    }
    const {TONE_MAP_IDS, installToneMaps} = await import('./scene/toneMaps.js')
    if (Object.hasOwn(TONE_MAP_IDS, key)) {
      installToneMaps(material, DEFAULT_TONE_MAP_GLSL)
      material.uniforms.uToneMap.value = TONE_MAP_IDS[key]
      this.toneMap = key
    }
    return this.toneMap
  }


  /**
   * Set the output colour space.  The app's is SRGBColorSpace (HDR.md,
   * "Colour spaces"): the atmosphere pass encodes the tone map's linear
   * values (its encodeOut), and three's materials drawn to the screen (the
   * overlay pass) are encoded by three's colorspace_fragment.
   * LinearSRGBColorSpace, for diagnosis, writes them unencoded: darker and
   * more contrasty, as the frame was before the pipeline was colour-managed.
   *
   * @param {string} space SRGBColorSpace or LinearSRGBColorSpace; another is ignored
   * @returns {string} The output colour space now
   */
  setOutputColorSpace(space) {
    if (space === SRGBColorSpace || space === LinearSRGBColorSpace) {
      this.renderer.outputColorSpace = space
      this._atmMesh.material.uniforms.uSrgbOut.value = space === SRGBColorSpace ? 1 : 0
    }
    return this.renderer.outputColorSpace
  }


  /**
   * Draw the sky at another gain than its body's data gives (`sunIntensity`;
   * Earth's 21, about 4.5 times the physical 4.71, standing in for aerosols:
   * composition.md, "Per-body data"), for diagnosis.
   *
   * @param {number|string|null} gain A positive number, or null (or '') for the body's own
   * @returns {number|null} The override now
   */
  setSkyGain(gain) {
    const g = gain === null || gain === '' ? NaN : Number(gain)
    this.skyGainOverride = Number.isFinite(g) && g > 0 ? g : null
    return this.skyGainOverride
  }


  /**
   * Show or hide the performance panels together: the render panel (the
   * tone map and the rendering's controls, perf/RenderPanel.js) and the perf
   * overlay (perf.js show: started here without `?perf=1`, and taken off
   * again on the next press), which has the frame's graphs and render info.
   * The render panel is created on the first show and then only hidden; its
   * module loads then too.  It sits bottom-right above the fullscreen
   * control, over the canvas; only its own box takes pointer events.
   *
   * @returns {boolean} whether the panel is now showing.
   */
  togglePerfPanel() {
    this._perfVisible = !this._perfVisible
    if (this._perfVisible && !this._perfPanelLoading) {
      this._perfPanelLoading = import('./perf/RenderPanel.js').then(({createPerfPanel}) => {
        const {root, panel} = createPerfPanel({
          doc: document, renderer: this.renderer, hdr: this.hdr, toneMap: this.toneMap,
          onToneMap: (key) => this.setToneMap(key),
          onColorSpace: (space) => this.setOutputColorSpace(space),
          skyGain: this.skyGainOverride,
          onSkyGain: (gain) => this.setSkyGain(gain),
          ui: this,
        })
        this._perfRoot = root
        this._renderPanel = panel
        this._showPerfPanel()
      }).catch((err) => {
        // Let the next press try again (a preview mid-deploy answered 503).
        // A browser may keep the failed import for the page's life: then a
        // reload does.
        this._perfPanelLoading = null
        this._perfVisible = false
        this._showPerfPanel()
        console.warn('Performance panel failed to load (press ` to retry, or reload):', err)
      })
    }
    this._showPerfPanel()
    return this._perfVisible
  }


  /** Apply _perfVisible to the render panel, once it's loaded, and to the perf overlay. */
  _showPerfPanel() {
    if (this._perfRoot) {
      this._perfRoot.style.display = this._perfVisible ? 'flex' : 'none'
    }
    perf.show(this, this._perfVisible)
  }


  /** Register keydown/keyup listeners to track held arrow keys. */
  _initArrowKeys() {
    const map = {ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right'}
    window.addEventListener('keydown', (e) => {
      if (map[e.key] !== undefined) {
        this._arrowKeys[map[e.key]] = true
        e.preventDefault() // prevent page scroll
      }
    })
    window.addEventListener('keyup', (e) => {
      if (map[e.key] !== undefined) {
        this._arrowKeys[map[e.key]] = false
      }
    })
  }


  /**
   * Adapt the tone-mapping exposure to the targeted body, so its sunlit
   * side shows at its albedo (exposure.js), easing between targets.  The
   * target is what the camera looks at, so looking at a far planet from
   * near another makes it the exposure target.  The Sun and other stars
   * keep the last body's exposure.  Landed, the eye is where it stands:
   * the body under the camera keys the exposure whatever is targeted
   * (from the Rubin seat with 2026 ED138 targeted, 47 au out, the target's
   * exposure was 2,200× Earth's, Earth's night ground keyed the meter at a
   * gain of 10, and the sky had no stars).
   */
  _updateExposure() {
    let target = targets.obj
    if (targets.landed) {
      const home = this._homeBody()
      if (home?.props?.radius) {
        target = home
      }
    } else {
      // A Suntan craft targeted keys it at its own distance from the Sun,
      // as a planet does, where its target object is the Sun, a star, which
      // keys nothing: at the relay's 35.5 solar radii 37 times Earth's
      // sunlight burned its model white (suntan/Suntan.md).
      target = this.sceneManager?.targetCraftNode?.() ?? target
    }
    if (target?.props?.radius && target.props.type !== 'star') {
      this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
      target.getWorldPosition(this._exposureBodyPos)
      if (this._worldGroup) {
        this._worldGroup.getWorldPosition(this._exposureSunPos)
      } else {
        this._exposureSunPos.set(0, 0, 0)
      }
      const distance = this._exposureBodyPos.distanceTo(this._exposureSunPos)
      if (distance > 0) {
        this._exposureGoal = exposureAt(distance)
      }
    }
    const now = performance.now()
    const dt = this._lastExposureMs === null ? Infinity : (now - this._lastExposureMs) / 1000
    this._lastExposureMs = now
    // The metered gain over the keyed exposure (_meter), eased in log
    // space with its own, slower time constant: the eye adapting to a dark
    // scene.  How fast is the observer's (the instrument's adaptation), not
    // the scene's.
    const adaptation = this._approach?.flight?.adaptation ?? this.instrument.adaptation
    this._meterGain = adaptMeterGain(this._meterGain, this._meterGainGoal, dt, adaptation)
    // The user's compensation, one multiplier over the metered exposure.
    const exposureGoal = renderExposure(this._exposureGoal, this._meterGain, this._evStops)
    this.renderer.toneMappingExposure = this._approachStep(easeExposure(
        this._liveExposure ?? this.renderer.toneMappingExposure, exposureGoal, dt, adaptation.exposureSeconds))
    // The gain this frame renders with, over the target-keyed exposure:
    // the eased exposure's, not the meter's goal nor _meterGain, which the
    // exposure's own easing trails.  Pre-exposure (HDR.md): everything of
    // absolute brightness (the stars, the Milky Way, the Sun's disc and
    // glow) is multiplied by it before the buffer, through
    // uExposureRelative (hdr.js absoluteUniforms), as a lit surface is by
    // toneMappingExposure, and the meter divides its readback by it.
    this._renderedGain = this.renderer.toneMappingExposure / this._exposureGoal
    absoluteUniforms.uExposureRelative.value = exposureRelative(this.renderer.toneMappingExposure)
    absoluteUniforms.uViewportHeight.value = this.height
    absoluteUniforms.uFovDegrees.value = this.camera.fov
  }


  /**
   * Whether the exposure has come to the meter's goal: what the homepage's
   * reveal waits for (Celestiary._homeSettled), with a reading taken since
   * the view changed (meterReadings).  Before a reading the goal is the
   * target's keyed exposure.
   *
   * @param {number} [stops] Within this many
   * @returns {boolean}
   */
  exposureSettled(stops = 1) {
    const goal = renderExposure(this._exposureGoal, this._meterGainGoal, this._evStops)
    const now = this.renderer.toneMappingExposure
    return goal > 0 && now > 0 && Math.abs(Math.log2(now / goal)) <= stops
  }


  /**
   * Travel to a body (Scene.goTo): the exposure follows the destination
   * on the way, and arrives at what the meter will settle on there
   * (exposure.js arrivalGain, approachExposure; HDR.md, "Travel").  Worked
   * out now, from the arrival pose: the body's disc, its phase and its
   * share of the frame from there.  Every planet and moon goes through
   * here, so each arrives exposed alike.
   *
   * @param {object} body The planet or moon gone to (Scene.objects')
   * @param {Vector3} arrivalWorld Where the camera arrives, world
   * @param {object} tween The travel (camera.js newCameraGoToTween), with
   *   travelProgress; the approach lasts while it's the camera's tween
   * @param {object} [opts]
   * @param {boolean} [opts.flight] A flight from the homepage
   *   (Celestiary._flyTo): the meter goes on reading, quickly, and the
   *   arrival's exposure comes in as the body's disc grows (flightExposure.js)
   */
  approach(body, arrivalWorld, tween, {flight = false} = {}) {
    this._approach = null
    this._liveExposure = null
    if (!tween?.travelProgress || !(body?.props?.radius?.scalar > 0) || body.props.type === 'star') {
      return
    }
    // The destination and what's beside it prepared on the way
    // (design/Transitions.md): near surfaces, shaders, maps.
    this.transitions?.begin(`travel:${body.props.name}`, {
      body, arrivalWorld: arrivalWorld.clone(), fromWorld: this.camera.getWorldPosition(new Vector3()),
    })
    this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
    const sun = new Vector3()
    if (this._worldGroup) {
      this._worldGroup.getWorldPosition(sun)
    }
    const centre = body.getWorldPosition(new Vector3())
    const arrival = this._sunlitEntry(body.props, centre, arrivalWorld, sun)
    // The arrival's frame: the camera there, facing the body, with what
    // else is in it (Earth beside the Moon anchors it too).
    this._arrivalView ??= new PerspectiveCamera()
    const view = this._arrivalView
    view.copy(this.camera, false)
    view.position.copy(arrivalWorld)
    view.up.set(0, 1, 0).applyQuaternion(this.camera.getWorldQuaternion(new Quaternion()))
    view.lookAt(centre)
    view.updateMatrixWorld()
    view.updateProjectionMatrix()
    const bodies = [arrival, ...this._sunlitBodies(view, body)]
    const keyed = arrival.keyedExposure
    const halfFov = this.camera.fov * Math.PI / 360
    const gain = arrivalGain(bodies, keyed, halfFov, keyed / exposureAt(ASTRO_UNIT_METER))
    if (!(gain > 0)) {
      return
    }
    const arrivalRadius = Math.asin(Math.min(body.props.radius.scalar / arrivalWorld.distanceTo(centre), 1))
    this._approach = {body, tween, gain, arrivalRadius, flight: flight ? this.flightMode : null}
    this._liveExposure = this.renderer.toneMappingExposure
  }


  /**
   * A flight from the homepage has arrived (Celestiary._endFlight), and
   * its view's own restore drops a go of its own, so its tween doesn't end
   * the way a go's does.  The meter takes the arrival's gain now: the
   * approach's, as _approachStep gives it to an arrival, or, with none (a
   * landing, the far stars), the gain its last readings asked for, which by
   * the flight's last turn are of the view itself.  Without this it went on
   * from the gain it had before the flight (the Sun's, stopped down) and
   * took seconds to come up.  The exposure still eases to it.
   */
  settleArrival() {
    this.transitions?.arrive()
    const a = this._approach
    this._approach = null
    this._liveExposure = null
    if (a && a.tween.travelProgress() >= 1) {
      this._meterGain = a.gain
      this._meterGainGoal = a.gain
      return
    }
    this._meterGain = this._meterGainGoal
  }


  /**
   * The exposure a frame renders with, given the one it would have without
   * a travel (`live`): while the camera travels to a body (approach), the
   * blend from live to the arrival's by the travel's progress; on arriving,
   * the meter is handed the arrival's gain, so it goes on from there
   * rather than from what it read on the way.  An approach interrupted
   * (another tween, a link restored) just ends: the exposure eases back to
   * the meter's from where the blend left it.
   *
   * @param {number} live
   * @returns {number}
   */
  _approachStep(live) {
    const a = this._approach
    if (!a?.flight) {
      this._setFlightCompression(0)
    }
    if (!a) {
      this._liveExposure = null
      return live
    }
    const progress = a.tween.travelProgress()
    if (targets.tween === a.tween && targets.obj === a.body) {
      this._liveExposure = live
      const arrival = renderExposure(this._exposureGoal, a.gain, this._evStops)
      if (a.flight) {
        return this._flightStep(a, live, arrival, progress)
      }
      return approachExposure(live, arrival, progress)
    }
    this._approach = null
    this._liveExposure = null
    if (progress >= 1 && targets.obj === a.body) {
      this.transitions?.arrive()
      // Arrived: the frame is the arrival's, at its exposure.
      this._meterGain = a.gain
      this._meterGainGoal = a.gain
      return renderExposure(this._exposureGoal, a.gain, this._evStops)
    }
    // Interrupted: from here the exposure eases to the meter's, and the
    // travel's preparation stops (what it did stays done).
    this.transitions?.cancel()
    return this.renderer.toneMappingExposure
  }


  /**
   * A flight's exposure (flightExposure.js): the sky's, the live meter's
   * held at the most it reached (boosted over the dark-adapted eye in the
   * `over` mode), until the destination's disc is big enough, then down to
   * the arrival's by stops as the disc grows, its highlights compressed in
   * the final pass (uFlightCompress) while it's over.
   *
   * @param {object} a The approach
   * @param {number} live The meter's exposure this frame
   * @param {number} arrival The arrival's
   * @param {number} progress The travel's
   * @returns {number}
   */
  _flightStep(a, live, arrival, progress) {
    a.body.getWorldPosition(this._exposureBodyPos)
    const dist = this._exposureBodyPos.distanceTo(this.camera.getWorldPosition(this._flightCameraPos ??= new Vector3()))
    const radius = Math.asin(Math.min(a.body.props.radius.scalar / Math.max(dist, 1e-30), 1))
    const span = flightSpanStops(radius, a.arrivalRadius, progress)
    const keyedOverEarth = this._exposureGoal / exposureAt(ASTRO_UNIT_METER)
    a.skyGain = Math.max(a.skyGain ?? 0, this._meterGain)
    a.sky = Math.max(a.sky ?? 0, live)
    const boost = flightBoost(a.skyGain, METER_GAIN_MAX / keyedOverEarth, a.flight.overStops, progress ** 8)
    const exposure = flightExposure(a.sky * boost, arrival, span)
    const compress = flightCompression(exposure, arrival)
    this._setFlightCompression(compress)
    this._flightLast = {radius, span, boost, compress, overStops: Math.log2(exposure / arrival)}
    return exposure
  }


  /** @param {number} strength The final pass's highlight compression, 0 to 1 */
  _setFlightCompression(strength) {
    const u = this._atmMesh?.material?.uniforms?.uFlightCompress
    if (u) {
      u.value = strength
    }
  }


  /**
   * The user's exposure compensation (evCompensation.js): stops over the
   * metered exposure, to boost or cut the frame.  Eased in as the exposure
   * is.
   *
   * @param {number} ev Stops, held to the range; anything but a number is 0
   */
  setExposureCompensation(ev) {
    this._evStops = clampEv(ev)
  }


  /** @returns {number} The exposure compensation, stops */
  exposureCompensation() {
    return this._evStops
  }


  /**
   * A gain on every star's light over the physical value (HDR.md,
   * "Physical stars"): 2 shows a magnitude more, 0.5 one less.  Not in the
   * settings or the permalink yet (those hold switches).
   *
   * @param {number} gain
   */
  setStarGain(gain) {
    absoluteUniforms.uStarGain.value = gain > 0 ? gain : 1
  }


  /**
   * The star field's limiting magnitude at a dark site, as the user sets
   * it (HDR.md, "Physical stars"), as magnitudes over LIMITING_MAGNITUDE
   * (6.5, the naked eye's) at the physical star gain: 0 is the default, and
   * a magnitude more is 2.5× the light.  Celestiary's `[` and `]` keys step
   * it by 0.5, as Celestia's do (starMagnitude.js).  Held as this offset, so
   * stepping back is exactly 0.
   *
   * @param {number} mag Magnitudes, held to the range; anything but a
   *   number is 0
   */
  setStarMagnitudeOffset(mag) {
    this._starMag = clampStarMag(mag)
    this.setStarGain(instrumentStarGain(this.instrument, this._starMag))
  }


  /**
   * The observer's numbers for the star shader (hdr.js absoluteUniforms;
   * observer/instrument.js): the detector's pool round a point, the pool's
   * radius in the instrument's degrees, the PSF's share in it, and the
   * sprite quad's largest side, held to the GPU's point-size range (a
   * point larger than it is drawn at the range's top, so the quad's
   * pixels must be sized to what is drawn).
   */
  _setObserverUniforms() {
    const psf = this.instrument.psf
    absoluteUniforms.uEyePointRad.value = this.instrument.pointPoolRad
    absoluteUniforms.uPoolRadiusDeg.value = psf.poolRadiusDeg
    absoluteUniforms.uCoreShare.value = psf.coreShare
    absoluteUniforms.uGlareModel.value = psf.glareModel ?? 0
    let maxPoint = STAR_MAX_SIZE_PX
    try {
      const gl = this.renderer.getContext()
      const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)
      if (range && range[1] > 0) {
        maxPoint = Math.min(maxPoint, range[1])
      }
    } catch {
      // A renderer with no context (tests): the default stands.
    }
    absoluteUniforms.uMaxStarSizePx.value = maxPoint
  }


  /** @returns {number} The offset the user set (setStarMagnitudeOffset), magnitudes */
  starMagnitudeOffset() {
    return this._starMag
  }


  /** @param {number} magnitude The limit wanted at the dark-adapted gain */
  setLimitingMagnitude(magnitude) {
    this.setStarMagnitudeOffset(magnitude - LIMITING_MAGNITUDE)
  }


  /** @returns {number} The limiting magnitude the user set (setLimitingMagnitude) */
  userLimitingMagnitude() {
    return LIMITING_MAGNITUDE + this._starMag
  }


  /**
   * @returns {number} The limiting magnitude at the current exposure, star
   *   gain and field of view (a telescope's field is deeper: exposure.js
   *   limitingMagnitude)
   */
  limitingMagnitude() {
    return limitingMagnitude(absoluteUniforms.uExposureRelative.value, absoluteUniforms.uStarGain.value,
        this.camera.fov, this.height)
  }


  /**
   * The renderer's exposure relative to a body's keyed one: 1 when it is
   * the exposure target at its own exposure, and whatever the metered gain
   * and the easing between targets make it otherwise.  What a Cesium
   * layer's frame, lit at the body's own irradiance, is scaled by to reach
   * the HDR buffer's units (CesiumLayers), as the sky is (uSkyExposure).
   *
   * @param {object} node The body's node
   * @returns {number}
   */
  exposureOf(node) {
    this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
    node.getWorldPosition(this._exposureBodyPos)
    if (this._worldGroup) {
      this._worldGroup.getWorldPosition(this._exposureSunPos)
    } else {
      this._exposureSunPos.set(0, 0, 0)
    }
    const distance = this._exposureBodyPos.distanceTo(this._exposureSunPos)
    return distance > 0 ? skyExposure(distance, this.renderer.toneMappingExposure) : 1
  }


  /**
   * Metered exposure (HDR.md): every METER_EVERY_FRAMES frames, the
   * atmosphere pass renders its linear composite (sky and scene, in
   * exposure units, before the tone map) into a 32×32 float target, whose
   * mean log luminance asks for a gain over the target-keyed exposure
   * (exposure.js meteredGain): 1 for a sunlit target, more for twilight,
   * the night side and deep space, less for the Sun's disc.  The gain asked
   * for is the scene's, whatever exposure the frame was rendered at, so
   * there is no loop to oscillate; _updateExposure eases toward it.
   *
   * The readback is asynchronous where it can be (HDR.md, "The meter's
   * readback"; meterReadback.js): a pixel-pack buffer and a fence, the
   * pixels taken a frame or more later, once the GPU has got there, so the
   * frame never waits for the GPU's backlog.  What the frame was rendered
   * with (its gain, the bodies in it) is kept with the read and used when
   * its pixels come back, so a late reading asks for the gain its own frame
   * asked for.  Every frame polls; the metering itself keeps its cadence.
   * Synchronous (readPixels into client memory) without WebGL2's sync
   * objects, in the LDR fallback (?hdr=0), and with ?meter=sync.
   *
   * The LDR fallback has no float target: its composite is display values
   * (the scene pass tone-mapped them), read into bytes.  In the dark, where
   * the gain matters, Neutral's toe is near linear, so the gain asked for
   * is close; in the bright it's under-read, and the gain stays at 1.
   */
  _meter() {
    const frame = this._meterCadence.frame
    const metering = this._meterCadence.advance()
    const readback = this._meterReadback()
    if (readback) {
      const reading = readback.poll(frame)
      if (reading) {
        this._meterLatency = reading.latency
        this._meterApply(reading.pixels, reading.meta)
      }
    }
    if (!metering) {
      return
    }
    const u = this._atmMesh.material.uniforms
    if (u.uDebug.value !== 0) {
      return
    }
    if (readback && !readback.canIssue()) {
      // Every buffer still in flight: skip this metering rather than wait.
      readback.skipped++
      return
    }
    this._meterRT ??= new WebGLRenderTarget(METER_SIZE, METER_SIZE,
        {type: this.hdr ? FloatType : UnsignedByteType, depthBuffer: false})
    u.uDebug.value = 7
    this.renderer.setRenderTarget(this._meterRT)
    this.renderer.render(this._atmScene, this._atmCamera)
    u.uDebug.value = 0
    const meta = this._meterContext()
    if (readback) {
      // The metering target is still bound for reading.
      readback.issue(meta, frame)
      this.renderer.setRenderTarget(null)
      return
    }
    this.renderer.setRenderTarget(null)
    this._meterPixels ??= new (this.hdr ? Float32Array : Uint8Array)(METER_SIZE * METER_SIZE * 4)
    this.renderer.readRenderTargetPixels(this._meterRT, 0, 0, METER_SIZE, METER_SIZE, this._meterPixels)
    this._meterLatency = 0
    this._meterApply(this._meterPixels, meta)
  }


  /**
   * Whether this frame is one the meter samples (_meter): true from the
   * frame's start until _meter runs at its end.  The one place that says
   * so, for work that must be drawn in a metered frame so the reading
   * doesn't shift (CesiumLayers' night lights, #194).  The sampled frame's
   * pixels are the ones read, whenever the asynchronous readback hands them
   * back; a sample skipped with the ring full (meterReadback.js) still
   * counts here, harmlessly.
   *
   * @returns {boolean}
   */
  isMeterFrame() {
    return this._meterCadence.isSampleFrame()
  }


  /**
   * The asynchronous readback (meterReadback.js), made on first use, or null
   * for the synchronous path: no WebGL2 sync objects, the LDR fallback, or
   * `?meter=sync` (for comparing the two on a machine at hand).
   *
   * @returns {AsyncReadback|null}
   */
  _meterReadback() {
    if (this._meterAsync === undefined) {
      const gl = this.renderer.getContext()
      const forcedSync = typeof location !== 'undefined' &&
        new URLSearchParams(location.search).get('meter') === 'sync'
      this._meterAsync = this.hdr && !forcedSync && asyncReadbackSupported(gl) ?
        new AsyncReadback(gl, {width: METER_SIZE, height: METER_SIZE}) : null
    }
    return this._meterAsync
  }


  /**
   * What the metering frame was rendered with, kept with its read: its
   * pixels are taken a frame or more later (_meter), when the gain, the
   * target and the bodies in view may have moved on.
   *
   * @returns {object}
   */
  _meterContext() {
    return {
      // The buffer holds the frame as exposed (pre-exposure, _updateExposure):
      // the reading over the gain it was rendered with is the scene's at the
      // keyed exposure, whatever the gain's goal or easing by the time it's read.
      renderedOverKeyed: this._renderedGain,
      exposureGoal: this._exposureGoal,
      halfFov: this.camera.fov * Math.PI / 360,
      canBeEmpty: this._frameCanBeEmpty(),
      sunlit: this._sunlitBodies(),
      luminous: this._luminousDiscs(),
      galaxyWeight: this._galaxyOutsideWeight(),
      pixelRatio: this.renderer.getPixelRatio(),
      // Rendered on the way to a body (approach), whose arrival sets the
      // gain: its reading is of a frame that is gone by then.  A flight's
      // reads on (flightExposure.js).
      approach: Boolean(this._approach && !this._approach.flight),
      // A flight's reading counts only while that flight lasts: one landing
      // after it is of space, and set the arrival's goal to the dark (Earth
      // white on arriving).
      flight: this._approach?.flight ? this._approach : null,
    }
  }


  /**
   * The gain a metering's pixels ask for, from what its frame was rendered
   * with (_meterContext), set as the goal _updateExposure eases toward.
   *
   * @param {Float32Array|Uint8Array} pixels The 32×32 RGBA composite
   * @param {object} ctx _meterContext's, from the frame they were rendered in
   */
  _meterApply(pixels, ctx) {
    this.meterReadings++
    const {renderedOverKeyed, exposureGoal, halfFov} = ctx
    const metered = meanLogLuminance(pixels, METER_SIZE * METER_SIZE)
    // The dark end is absolute, over Earth's keyed exposure (meteredGain).
    // A frame of zeros means "nothing drawn yet" only while the scene
    // loads (frameCanBeEmpty): once loaded, black is dark.
    // A sunlit body in the frame anchors the gain, continuously in its
    // share of the field (sunlitBodyGain); the hard cap is logged (starsDebug).
    this._sunlit = ctx.sunlit
    this._meterCap = sunlitBodyCap(this._sunlit, exposureGoal, halfFov)
    const keyedOverEarth = exposureGoal / exposureAt(ASTRO_UNIT_METER)
    const metered0 = sunlitBodyGain(meteredGain(metered, renderedOverKeyed, ctx.canBeEmpty, keyedOverEarth),
        this._sunlit, exposureGoal, halfFov)
    // A resolved self-luminous disc (the Sun's) brings the gain to what
    // shows its surface, blended in as it grows (luminousDiscGain).
    this._luminous = ctx.luminous
    const gain1 = luminousDiscGain(metered0, this._luminous, keyedOverEarth, ctx.pixelRatio)
    // The galaxy from outside: exposed as a photograph of it (galaxyGain).
    this._galaxyWeight = ctx.galaxyWeight
    const gain = galaxyGain(gain1, metered, renderedOverKeyed, this._galaxyWeight, keyedOverEarth)
    // What was read, at the keyed exposure, for probing (HDR.md).
    this._meterLast = {
      mean: Math.exp(metered.meanLog) / renderedOverKeyed,
      highlight: metered.highlight / renderedOverKeyed,
      blown: metered.blown / renderedOverKeyed,
      max: metered.max / renderedOverKeyed,
      litHighlight: metered.litHighlight / renderedOverKeyed,
      litFraction: metered.litFraction,
      galaxyWeight: this._galaxyWeight,
      latency: this._meterLatency ?? 0,
      gain,
    }
    if (Number.isFinite(gain) && !ctx.approach && (!ctx.flight || ctx.flight === this._approach)) {
      this._meterGainGoal = gain
    }
  }


  /**
   * How far outside the galaxy the camera is, for the meter's galaxy
   * anchor (exposure.js galaxyGain): the Milky Way's own measure
   * (MilkyWay.js, galaxyModel.js outsideWeight), 0 while it's hidden or
   * not yet baked.
   *
   * @returns {number}
   */
  _galaxyOutsideWeight() {
    return this._galaxyShown()?.userData.galaxy.outsideWeight ?? 0
  }


  /**
   * @returns {object|null} The Milky Way's mesh, when it is baked and
   *   shown (its own and every parent's visibility: the `U` toggle, AR)
   */
  _galaxyShown() {
    this._milkyWay ??= this.scene.getObjectByName('MilkyWay') ?? null
    const mw = this._milkyWay
    const state = mw?.userData?.galaxy
    if (!mw || !state?.ready || !mw.visible || !mw.material?.visible) {
      return null
    }
    for (let p = mw.parent; p; p = p.parent) {
      if (!p.visible) {
        return null
      }
    }
    return mw
  }


  /**
   * The camera from the Sun in AU, in the scene's ecliptic axes (the world
   * group's: X the equinox, Y the ecliptic's north pole), and the world's
   * rotation into those axes; null without a world group (the guide's
   * pages, with one star at the origin and no solar system round it).
   *
   * @returns {{cam: Vector3, worldToEcl: Matrix3}|null}
   */
  _heliocentric() {
    this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
    if (!this._worldGroup) {
      return null
    }
    this._helio ??= {cam: new Vector3(), sun: new Vector3(), worldToEcl: new Matrix3()}
    const h = this._helio
    this._worldGroup.getWorldPosition(h.sun)
    h.worldToEcl.setFromMatrix4(this._worldGroup.matrixWorld).transpose()
    this.camera.getWorldPosition(h.cam).sub(h.sun).applyMatrix3(h.worldToEcl).multiplyScalar(1 / ASTRO_UNIT_METER)
    return h
  }


  /**
   * Whether the night sky's light can show in this frame (HDR.md, "Cost:
   * by day, and with time running"): its brightest, the galaxy's bulge, the
   * zodiacal light by the Sun and airglow at the horizon, at this exposure
   * and the eye's response to it, against half a step of the screen.  By
   * day it is 4 times under (14 before the screen was encoded), and it
   * stays under to a gain of about 4, early in civil twilight,
   * so the galaxy's march and the zodiacal light's cache aren't run and the
   * pass draws none of it (the user's 18 FPS looking at the Sun from the
   * ground with time running: the sky turned, so the march ran every frame
   * for light a billionth of the frame's).
   * Before the scene pass, where the march runs; it sets the Milky Way's
   * `skip`.
   */
  _updateNightSkyShown() {
    const exposure = absoluteUniforms.uExposureRelative.value
    const helio = this._heliocentric()
    const zodiacal = helio ? s10Value(zodiacalBrightest(helio.cam.toArray())) : 0
    const glow = this._lastAtmPlanet ? (airglowOf(this._lastAtmPlanet.props.atmosphere)?.zenithValue ?? 0) * 7 : 0
    const brightest = (GALAXY_BRIGHTEST + zodiacal + glow) * exposure *
      extendedGain(exposure, this._galaxyOutsideWeight())
    this._nightSkyShown = this.hdr && brightest > NIGHT_SKY_SKIP_VALUE && !this._groundFillsView()
    this._milkyWay ??= this.scene.getObjectByName('MilkyWay') ?? null
    if (this._milkyWay?.userData.galaxy) {
      this._milkyWay.userData.galaxy.skip = this.hdr && !this._nightSkyShown
    }
  }


  /**
   * Whether the ground of the body whose atmosphere the pass draws fills
   * the view (viewCache.js raysAllHitSphere, its four corner rays), seen
   * from under its airglow's layer: then nothing of the night sky's light
   * shows (#187: from the surface looking down).
   *
   * @returns {boolean}
   */
  _groundFillsView() {
    const planet = this._lastAtmPlanet
    const radius = planet?.props?.radius?.scalar
    if (!(radius > 0)) {
      return false
    }
    this._groundCheck ??= {centre: new Vector3(), eye: new Vector3(), corner: new Vector3(), dirs: [[], [], [], []]}
    const g = this._groundCheck
    planet.getWorldPosition(g.centre)
    this.camera.getWorldPosition(g.eye)
    // Over its airglow's layer, the layer is between the eye and the
    // ground: Earth's night side from orbit has it.
    const glow = airglowOf(planet.props.atmosphere)
    if (glow && g.eye.distanceTo(g.centre) > radius + glow.height - (glow.thickness / 2)) {
      return false
    }
    for (let i = 0; i < 4; i++) {
      g.corner.set(i % 2 ? 1 : -1, i < 2 ? -1 : 1, 0.5).unproject(this.camera).sub(g.eye).normalize()
      g.dirs[i] = g.corner.toArray(g.dirs[i])
    }
    return raysAllHitSphere(g.eye.toArray(), g.dirs, g.centre.toArray(), radius)
  }


  /**
   * The night sky's own light, for the atmosphere pass (HDR.md, "The night
   * sky's own light"; nightSky.js, eye.js): the galaxy's march while it's
   * shown; the zodiacal light's cache (ZodiacalLight.js), the dust cloud
   * integrated from the camera; and the eye's response to extended light at
   * this exposure, its gain and whether the frame is an eye's or a
   * photograph's (the galaxy from outside, exposure.js galaxyGain).  The
   * airglow is the atmosphere's (_updateAtmUniforms).  None of it while it
   * can't show (_updateNightSkyShown).
   */
  _updateNightSky() {
    const u = this._atmMesh.material.uniforms
    // The galaxy's own draw only runs its march where this pass draws its
    // light (MilkyWay.js); the LDR fallback's draw composites it.
    this._milkyWay ??= this.scene.getObjectByName('MilkyWay') ?? null
    if (this._milkyWay) {
      this._milkyWay.material.colorWrite = !this.hdr
    }
    const shown = this._nightSkyShown === true
    // The pass's night-sky code is compiled in only while it can show.
    const mat = this._atmMesh.material
    if (mat.defines && mat.defines.NIGHT_SKY !== (shown ? 1 : 0)) {
      mat.defines.NIGHT_SKY = shown ? 1 : 0
      mat.needsUpdate = true
    }
    const target = shown ? this._galaxyShown()?.userData.galaxy.target?.value : null
    u.uGalaxy.value = target?.texture ?? null
    u.uGalaxyScale.value = target ? 1 / STORE_SCALE : 0
    const helio = shown ? this._heliocentric() : null
    if (helio) {
      this._zodiacal ??= new ZodiacalLight()
      this._nightView ??= new Matrix3()
      this._nightView.setFromMatrix4(this.camera.matrixWorld).premultiply(helio.worldToEcl)
      const p = this.camera.projectionMatrix.elements
      const size = this.renderer.getDrawingBufferSize(this._zodiacalSize ??= new Vector2())
      u.uZodiacal.value = this._zodiacal.update(this.renderer, helio.cam, this._nightView, [p[0], p[5], p[8], p[9]],
          size.x, size.y)
      u.uZodiacalScale.value = s10Value(1) / ZODIACAL_STORE
    } else {
      u.uZodiacalScale.value = 0
    }
    const outside = this._galaxyOutsideWeight()
    u.uExtendedGain.value = extendedGain(absoluteUniforms.uExposureRelative.value, outside)
    u.uEyeMode.value = 1 - outside
  }


  /**
   * Whether a black frame can be the scene still loading (exposure.js
   * frameCanBeEmpty): the star catalogue not yet drawn, or the exposure
   * target's surface not yet in (Planet.surfaceReady).  Deciding it from
   * the meter's pixels missed a star field (its points are sparse and
   * faint at the keyed exposure, and a GPU may flush them to zero) and
   * held the gain at 1: no stars, and nothing in the console.
   *
   * @returns {boolean}
   */
  _frameCanBeEmpty() {
    const target = targets.obj
    return frameCanBeEmpty(this.hdr, this._starsDrawn(), !target || target.surfaceReady?.() !== false)
  }


  /**
   * Whether the star catalogue is drawn: as its brightness tiers, the
   * bright tier and the tiles the view wants (Stars.drawn; Stars.md,
   * "Brightness tiers"); as one geometry (a given catalogue, stars.dat),
   * its points added.
   *
   * @returns {boolean}
   */
  _starsDrawn() {
    this._starsObj ??= this.scene.getObjectByName('Stars') ?? null
    if (typeof this._starsObj?.drawn === 'function') {
      return this._starsObj.drawn()
    }
    this._starsPoints ??= this.scene.getObjectByName('StarsPoints') ?? null
    return Boolean(this._starsPoints)
  }


  /**
   * Whether the scene is in: the star catalogue drawn and the target's
   * surface loaded, as the meter judges a loading frame (_frameCanBeEmpty),
   * in the LDR fallback too.  The first load's reveal waits for it
   * (Celestiary.frame).
   *
   * @returns {boolean}
   */
  sceneReady() {
    const target = targets.obj
    return this._starsDrawn() && (!target || target.surfaceReady?.() !== false)
  }


  /**
   * The planets and moons in the frame, for the meter's sunlit-body anchor
   * (exposure.js sunlitBodyGain, and sunlitBodyCap for starsDebug): each
   * one's angular radius, lit fraction (from its phase angle), keyed
   * exposure at its distance from the Sun, Bond albedo, disc diameter in
   * pixels and share of the frame's pixels.  A body whose centre projects
   * within the frame plus its own radius counts; one not drawn (its LOD,
   * or hidden) doesn't.
   *
   * @param {object} [camera] The view: the frame's camera, or the arrival
   *   of a travel (approach)
   * @param {object} [except] A body to leave out
   * @returns {Array<{angularRadius: number, litFraction: number, keyedExposure: number, albedo: number,
   *   diameterPx: number, frameFraction: number}>}
   */
  _sunlitBodies(camera = this.camera, except = null) {
    const objects = this.sceneManager?.objects
    if (!objects) {
      return []
    }
    this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
    this._sunlitVectors ??= [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
    const [sun, cam, body, ndc] = this._sunlitVectors
    if (this._worldGroup) {
      this._worldGroup.getWorldPosition(sun)
    } else {
      sun.set(0, 0, 0)
    }
    camera.getWorldPosition(cam)
    const bodies = []
    const candidates = Object.keys(objects).filter((name) => {
      const o = objects[name]
      return SUNLIT_TYPES.has(o?.props?.type) && o.props.radius && o.visible && !name.endsWith('.orbitPosition')
    }).map((name) => objects[name])
    // The Suntan craft whose models show, which aren't in the scene's
    // objects: sunlit spacecraft as Webb is.
    candidates.push(...(this.sceneManager.sunlitCraft?.() ?? []))
    for (const o of candidates) {
      if (o === except) {
        continue
      }
      o.getWorldPosition(body)
      const distance = body.distanceTo(cam)
      const radius = o.props.radius.scalar
      if (!(distance > radius)) {
        continue
      }
      const angularRadius = Math.asin(radius / distance)
      ndc.copy(body).project(camera)
      const marginY = angularRadius / (camera.fov * Math.PI / 360)
      const marginX = marginY / Math.max(camera.aspect, 1e-6)
      if (!(ndc.z < 1 && ndc.z > -1 && Math.abs(ndc.x) < 1 + marginX && Math.abs(ndc.y) < 1 + marginY)) {
        continue
      }
      bodies.push(this._sunlitEntry(o.props, body, cam, sun))
    }
    return bodies
  }


  /**
   * One body as the meter's sunlit-body anchor takes it (_sunlitBodies,
   * exposure.js sunlitBodyGain), seen from a camera position: its angular
   * radius, lit fraction (from its phase angle), keyed exposure at its
   * distance from the Sun, Bond albedo, the Moon's highlight, its disc's
   * diameter in pixels and share of the frame's pixels, at the camera's
   * field of view.  Used for the frame (_sunlitBodies) and for the
   * arrival of a travel (approach).
   *
   * @param {object} props The body's
   * @param {Vector3} body Its centre, world
   * @param {Vector3} cam The camera, world
   * @param {Vector3} sun The Sun, world
   * @returns {{angularRadius: number, litFraction: number, keyedExposure: number, albedo: number,
   *   highlight: number, diameterPx: number, frameFraction: number}}
   */
  _sunlitEntry(props, body, cam, sun) {
    const distance = body.distanceTo(cam)
    const angularRadius = Math.asin(Math.min(props.radius.scalar / distance, 1))
    const toSun = sun.clone().sub(body)
    const toCam = cam.clone().sub(body)
    const cosPhase = toSun.lengthSq() > 0 && toCam.lengthSq() > 0 ? toSun.normalize().dot(toCam.normalize()) : 1
    const pxRad = (this.camera.fov * Math.PI / 180) / Math.max(this.height, 1)
    const diameterPx = 2 * angularRadius / pxRad
    return {
      angularRadius,
      litFraction: (1 + cosPhase) / 2,
      keyedExposure: exposureAt(Math.max(body.distanceTo(sun), 1)),
      albedo: props.albedo,
      // The Moon's brightest surface at its phase, by its photometric
      // function (exposure.js highlightReflectance); Lambert's otherwise.
      highlight: props.photometry === 'lunar' ? lunarHighlight(Math.acos(Math.min(Math.max(cosPhase, -1), 1))) : 0,
      diameterPx,
      frameFraction: (Math.PI * ((diameterPx / 2) ** 2)) / Math.max(this.width * this.height, 1),
    }
  }


  /**
   * Bisects what hides one star on the machine at hand (the user's M2 lost
   * Alnilam at some views; no render here did): renders the frame and
   * reads the star's pixel, then again with each candidate group hidden
   * in turn (the asterism and expansion lines, the Milky Way, the galaxy,
   * labels, the Sun and planets with their sprites and shells), and
   * restores them.  Logs the star's projection, its sprite by the
   * shader's law (starSprite), its clip z by float32 (starClipZ), and the
   * pixel's luma per configuration: a configuration that brings the star
   * back names the occluder; none, and the loss is in the star draw
   * itself on that GPU.  `c.ui.starProbe('Alnilam')` in the console.
   *
   * @param {string} name A star's name in the catalogue
   * @returns {object} What it logs
   */
  starProbe(name) {
    const catalog = this.useStore?.getState?.()?.starsCatalog
    const hip = catalog?.hipByName?.get(name)
    // The Points drawing it: the catalogue's one geometry, or its tile.
    const found = hip === undefined ? null : this.scene.getObjectByName('Stars')?.pointOf?.(hip)
    if (!found) {
      console.log('starProbe: no star', name)
      return null
    }
    const {points, index} = found
    const g = points.geometry
    const hi = g.getAttribute('position').array
    const lo = g.getAttribute('positionLow').array
    const lumens = g.getAttribute('lumens').array[index]
    points.updateMatrixWorld(true)
    const world = new Vector3(hi[index * 3] + lo[index * 3], hi[(index * 3) + 1] + lo[(index * 3) + 1],
        hi[(index * 3) + 2] + lo[(index * 3) + 2]).applyMatrix4(points.matrixWorld)
    const cam = this.camera.getWorldPosition(new Vector3())
    const distance = world.distanceTo(cam)
    const ndc = world.clone().project(this.camera)
    const px = Math.round((ndc.x + 1) / 2 * this.width)
    const py = Math.round((1 - ndc.y) / 2 * this.height)
    const sun1au = 3.0e28 / (4 * Math.PI * (1.495978707e11 ** 2))
    const ratio = lumens / (4 * Math.PI * distance * distance) / sun1au
    const gl = this.renderer.getContext()
    const one = new Uint8Array(4)
    // The brightest pixel within 2 px of the projection, and within 16 px
    // (a point drawn off its projection shows there and not here).
    const readLuma = (reach = 2) => {
      this.renderLoop(performance.now())
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      let best = 0
      let at = null
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const x = px + dx
          const y = gl.drawingBufferHeight - 1 - (py + dy)
          if (x < 0 || y < 0 || x >= gl.drawingBufferWidth || y >= gl.drawingBufferHeight) {
            continue
          }
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one)
          const l = (0.2126 * one[0]) + (0.7152 * one[1]) + (0.0722 * one[2])
          if (l > best) {
            best = l
            at = [dx, dy]
          }
        }
      }
      return reach > 2 ? {luma: +best.toFixed(1), at} : +best.toFixed(1)
    }
    const groups = {
      asterisms: (o) => o.name === 'AsterismLines',
      expansion: (o) => /Colonization|Expansion/i.test(o.name) && o.isMesh,
      milkyWay: (o) => /MilkyWay/i.test(o.name) && (o.isPoints || o.isMesh),
      galaxy: (o) => /^Galaxy/i.test(o.name) && (o.isPoints || o.isMesh),
      labels: (o) => (o.isSprite || o.isMesh) && /label/i.test(o.name),
      sunAndPlanets: (o) => (o.isMesh || o.isPoints || o.isSprite) && o.name !== 'StarsPoints' &&
        !/AsterismLines|MilkyWay|^Galaxy|label/i.test(o.name) && o.props === undefined && this._underBody(o),
    }
    const luma = {asIs: readLuma(), within16px: readLuma(16)}
    for (const [key, test] of Object.entries(groups)) {
      const hidden = []
      this.scene.traverse((o) => {
        if (o !== points && o.visible && test(o)) {
          o.visible = false
          hidden.push(o)
        }
      })
      luma[key] = hidden.length ? readLuma() : null
      hidden.forEach((o) => (o.visible = true))
      luma[`${key}Hidden`] = hidden.length
    }
    const radius = g.getAttribute('radius').array[index]
    const sprite = starSprite(ratio, absoluteUniforms.uExposureRelative.value,
        {fovDegrees: this.camera.fov, heightPx: this.height, starGain: absoluteUniforms.uStarGain.value,
          maxSizePx: absoluteUniforms.uMaxStarSizePx.value})
    // Clip w: the distance along the view axis.
    const viewZ = -world.clone().applyMatrix4(this.camera.matrixWorldInverse).z
    const clipZ = starClipZ(viewZ, this.camera.near, this.camera.far)
    const out = {
      name, hip, index, distanceLy: distance / 9.461e15, px, py, ndc: [ndc.x, ndc.y, ndc.z],
      attributes: {lumens, radius, finite: Number.isFinite(lumens) && Number.isFinite(radius)},
      sprite, clipZ, meterGain: this._meterGain, luma,
    }
    // One line, so a console screenshot carries it all.
    const f = (v) => (typeof v === 'number' ? +v.toPrecision(4) : v)
    const flat = [`star ${name} hip ${hip} ${f(distance / 9.461e15)} ly at px ${px},${py}`,
      `ndc ${ndc.x.toFixed(4)},${ndc.y.toFixed(4)},${ndc.z.toFixed(8)}`,
      `lumens ${f(lumens)} radius ${f(radius)}`,
      `sprite size ${f(sprite.sizePx)} sigma ${f(sprite.sigma)} peak ${f(sprite.peak)} flat ${sprite.flat}`,
      `wing ${f(sprite.wingRadiusPx)} px`,
      `clip w ${f(clipZ.w)} w²Inf ${clipZ.wSquaredOverflows} onFarPlane ${clipZ.onFarPlane} ulpsInside ${f(clipZ.ulpsInside)}`,
      `gain ${f(this._meterGain)}`,
      `luma ${Object.entries(luma).map(([k, v]) => `${k}=${typeof v === 'object' && v ? `${v.luma}@${v.at}` : v}`).join(' ')}`]
    console.log(`starProbe: ${flat.join(' | ')}`)
    console.log('starProbe', out)
    return out
  }


  /**
   * @param {object} o A scene node
   * @returns {boolean} Whether it hangs under a planet, moon or star object
   */
  _underBody(o) {
    for (let p = o.parent; p; p = p.parent) {
      if (p.props?.type === 'planet' || p.props?.type === 'moon' || p.props?.type === 'star') {
        return true
      }
    }
    return false
  }


  /**
   * The self-luminous discs in the frame, for the meter (exposure.js
   * luminousDiscGain): each star object (the Sun) whose mesh is in the
   * frame, with its disc's diameter in pixels and its surface radiance at
   * Earth's keyed exposure: the Sun's times the star's surface brightness over
   * the Sun's (Star.js discRadianceRelSun).
   *
   * @returns {Array<{diameterPx: number, radianceAtEarthKeyed: number}>}
   */
  _luminousDiscs() {
    const objects = this.sceneManager?.objects
    if (!objects) {
      return []
    }
    this._sunlitVectors ??= [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
    const [, cam, body, ndc] = this._sunlitVectors
    this.camera.getWorldPosition(cam)
    const pxRad = (this.camera.fov * Math.PI / 180) / Math.max(this.height, 1)
    const discs = []
    for (const name of Object.keys(objects)) {
      const o = objects[name]
      if (o?.props?.type !== 'star' || !o.props.radius || !o.visible || name.endsWith('.orbitPosition')) {
        continue
      }
      o.getWorldPosition(body)
      const distance = body.distanceTo(cam)
      const radius = o.props.radius.scalar
      if (!(distance > radius)) {
        continue
      }
      const angularRadius = Math.asin(radius / distance)
      ndc.copy(body).project(this.camera)
      const marginY = angularRadius / (this.camera.fov * Math.PI / 360)
      const marginX = marginY / Math.max(this.camera.aspect, 1e-6)
      if (!(ndc.z < 1 && ndc.z > -1 && Math.abs(ndc.x) < 1 + marginX && Math.abs(ndc.y) < 1 + marginY)) {
        continue
      }
      // What's seen of it past the bodies in front (an eclipse: Star.visibleFraction,
      // sun/eclipse.js): the visible part's equivalent disc; none in totality.
      const visible = o.visibleFraction ?? 1
      if (!(visible > ECLIPSED_DISC)) {
        continue
      }
      discs.push({diameterPx: 2 * angularRadius * Math.sqrt(visible) / pxRad,
        radianceAtEarthKeyed: SUN_DISC_RADIANCE * (o.discRadianceRelSun ?? 1)})
    }
    return discs
  }


  /**
   * The star field's state, for checking a build on a machine at hand
   * (`c.ui.starsDebug()` in the console; HDR.md "Physical stars"): the
   * exposure and the metered gain with the meter's last reading, the
   * limiting magnitude, the GPU's point-size range and fragment precision,
   * whether the star program compiled, and a few stars' sprites by the
   * shader's law (exposure.js starSprite) at this exposure.
   *
   * @returns {object} What it logs
   */
  starsDebug() {
    const gl = this.renderer.getContext()
    const material = this.scene.getObjectByName('Stars')?.pointsMaterial ?? null
    const program = material ? this.renderer.properties.get(material)?.currentProgram : null
    const gain = absoluteUniforms.uExposureRelative.value
    const starGain = absoluteUniforms.uStarGain.value
    const opts = {fovDegrees: this.camera.fov, heightPx: this.height, starGain,
      maxSizePx: absoluteUniforms.uMaxStarSizePx.value}
    const stars = {}
    for (const [name, magnitude] of [['Sirius', -1.46], ['Vega', 0.03], ['mag 3', 3], ['mag 6', 6], ['mag 6.5', 6.5]]) {
      stars[name] = starSprite(illuminanceRatio(magnitude), gain, opts)
    }
    const highp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)
    const out = {
      size: [this.width, this.height],
      pixelRatio: this.renderer.getPixelRatio(),
      hdr: this.hdr,
      exposure: this.renderer.toneMappingExposure,
      keyedExposure: this._exposureGoal,
      meterGain: this._meterGain,
      meterGainGoal: this._meterGainGoal,
      renderedGain: this._renderedGain,
      meterLast: this._meterLast ?? null,
      meterCap: this._meterCap ?? Infinity,
      galaxyOutsideWeight: this._galaxyOutsideWeight(),
      // The night sky's light and the eye's response to it (HDR.md, "The
      // eye and extended light").
      nightSky: (({uExtendedGain, uEyeMode, uZodiacalScale, uGalaxyScale, uAirglow}) => ({
        shown: this._nightSkyShown === true, zodiacalRenders: this._zodiacal?.renders ?? 0,
        extendedGain: uExtendedGain.value, eyeMode: uEyeMode.value, zodiacalScale: uZodiacalScale.value,
        galaxy: uGalaxyScale.value > 0, airglowZenith: uAirglow.value.z,
      }))(this._atmMesh.material.uniforms),
      sunlitBodies: this._sunlitBodies(),
      luminousDiscs: this._luminousDiscs(),
      frameCanBeEmpty: this._frameCanBeEmpty(),
      exposureRelative: gain,
      starGain,
      limitingMagnitude: limitingMagnitude(gain, starGain, this.camera.fov, this.height),
      pointSizeRange: Array.from(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)),
      fragmentHighp: highp ? {rangeMin: highp.rangeMin, rangeMax: highp.rangeMax, precision: highp.precision} : null,
      starsDrawn: this._starsDrawn(),
      program: program ? (program.diagnostics ?? 'compiled') : 'none',
      maxStarSizePx: absoluteUniforms.uMaxStarSizePx.value,
      instrument: this.instrument.name,
      stars,
    }
    console.log('stars', out)
    return out
  }


  /**
   * Updates fullscreen atmosphere pass uniforms from the current scene target.
   * When no atmosphere target, sets uAtmosphereRadius = uGroundRadius so scatter
   * returns zero and the scene colour passes through unchanged.
   */
  _updateAtmUniforms() {
    const u = this._atmMesh.material.uniforms
    u.tDiffuse.value = this._sceneRT.texture
    u.tDepth.value = this._sceneRT.depthTexture
    u.uNear.value = this.camera.near
    u.uFar.value = this.camera.far
    u.uProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse)

    if (this._arMode) {
      // AR mode: skip the atmosphere altogether so daytime sky doesn't
      // paint over the stars and asterism overlay.  Set by Scene.enterAR
      // and cleared by Scene.exitAR.  Stage 2 (camera passthrough) will
      // re-enable the atmosphere with premultiplied-alpha blending.
      u.uAtmEnabled.value = 0.0
      return
    }

    // Which planet's atmosphere to render: the one the camera is in, else
    // the target's when the camera is near it (not a distant moon's, Titan's
    // from Saturn), else the last (the Sun targeted after 'u').
    this.camera.getWorldPosition(this._camWorldAtm)
    const atmTarget = atmosphereBody({
      home: this._homeBody(),
      target: targets.obj,
      last: this._lastAtmPlanet,
      distanceTo: (body) => this._camWorldAtm.distanceTo(body.getWorldPosition(this._pWorldAtm)),
    })

    if (!atmTarget) {
      // No atmosphere ever seen — kill the pass via the shader's gate.  We
      // can't simply "push the planet far away" as a sentinel because the
      // in-shader rsi() squares |eyePos|, and any sentinel large enough to
      // miss the atmosphere would itself overflow float32.
      u.uAtmEnabled.value = 0.0
      return
    }
    // A Cesium layer standing in for this body may draw its own atmosphere
    // (Earth; CESIUM.md), all of it once it's taken over, fading in as it
    // does.  Over Cesium's Mars the pass runs.
    const cesiumShare = this.layers.atmosphereShare(atmTarget)
    // Nor over a body with no surface drawn yet: its colour map is loading
    // (Planet.surfaceReady) and no Cesium layer stands in.  The haze over
    // nothing read as a blue disc before the surface appeared.
    const noSurface = atmTarget.surfaceReady?.() === false && !this.layers.isActive(atmTarget)
    if (cesiumShare >= 1 || noSurface) {
      u.uAtmEnabled.value = 0.0
      return
    }
    u.uAtmStrength.value = 1 - cesiumShare
    const atmos = atmTarget.props.atmosphere
    const R = atmTarget.props.radius.scalar

    atmTarget.getWorldPosition(this._pWorldAtm)
    this.camera.getWorldPosition(this._camWorldAtm)
    // Skip the post-process when the camera is too far from the atmosphere
    // for the in-shader rsi() to remain numerically stable.  rsi squares
    // |eyePos| (and 2·dot(rayDir, eyePos)), so once |eyePos| approaches
    // sqrt(FLT_MAX) ≈ 1.8e19 m, b² overflows to +Inf for forward-aligned
    // rays while c is still finite — d becomes spuriously positive and rsi
    // returns bogus intersections instead of the correct "miss," painting
    // huge garbage halos over the screen.  At these distances the
    // atmosphere is far below sub-pixel anyway, so skipping is the right
    // call.  Use the shader gate rather than a sentinel uniform value, for
    // the same reason as the no-target branch above.
    const camDist = this._camWorldAtm.distanceTo(this._pWorldAtm)
    const FLT_SAFE_DIST = 1e15 // |eyePos|² stays below ~1e30, decades from FLT_MAX
    // Nor past where rsi's float32 can tell the disc from the sky
    // (atmosphereBody.js ATMOSPHERE_MAX_RADII): Jupiter from Earth drew as
    // speckle.
    if (camDist > FLT_SAFE_DIST || !atmosphereResolvable(camDist, R)) {
      u.uAtmEnabled.value = 0.0
      return
    }
    u.uAtmEnabled.value = 1.0
    // The body's airglow (nightSky.js airglowOf): its layer's radii, its
    // zenith light at Earth's keyed exposure, and 1 / its thickness.  Only
    // within AIRGLOW_MAX_RADII of it: the layer's chord is a difference of
    // squares of the eye's distance in float32, noise from much farther (a
    // speck of it at Earth's place, from 1 AU), where the layer is under a
    // pixel anyway.  None while the night sky can't show (by day: its path
    // isn't traced).
    const glow = airglowOf(atmos)
    if (glow && camDist < AIRGLOW_MAX_RADII * R && this._nightSkyShown !== false) {
      const rIn = R + glow.height - (glow.thickness / 2)
      u.uAirglow.value.set(rIn, rIn + glow.thickness, glow.zenithValue, 1 / glow.thickness)
      u.uAirglowColor.value.set(...AIRGLOW_COLOR)
    } else {
      u.uAirglow.value.set(0, 0, 0, 0)
    }
    u.uPlanetCenter.value
        .copy(this._pWorldAtm)
        .applyMatrix4(this.camera.matrixWorldInverse)
    u.uSunDirection.value
        .copy(this._pWorldAtm).negate().normalize()
        .transformDirection(this.camera.matrixWorldInverse)

    u.uGroundRadius.value = R
    u.uAtmosphereRadius.value = R + atmos.height.scalar
    // In an eclipse the air is lit by what it sees of the Sun (sun/eclipse.js),
    // and in totality by the light scattered in from outside the shadow
    // (Sun.md, "Eclipses").
    u.uSunIntensity.value = (this.skyGainOverride ?? skyGain(atmos)) * eclipsedSky(this.sceneManager?.objects?.sun, atmTarget,
        camDist < R + atmos.height.scalar)
    // The sky in exposure units: its planet's sunlight at the renderer's
    // exposure (HDR.md).  The Sun is at the world group's origin.
    this._worldGroup ??= this.scene.getObjectByName('WorldGroup') ?? null
    if (this._worldGroup) {
      this._worldGroup.getWorldPosition(this._exposureSunPos)
    } else {
      this._exposureSunPos.set(0, 0, 0)
    }
    const sunDist = this._pWorldAtm.distanceTo(this._exposureSunPos)
    u.uSkyExposure.value = sunDist > 0 ? skyExposure(sunDist, this.renderer.toneMappingExposure) : 1
    u.uRayleigh.value.set(...atmos.rayleigh)
    u.uRayleighScaleHeight.value = atmos.rayleighScaleHeight.scalar
    const mie = mieParams(atmos)
    const ozone = ozoneParams(atmos)
    u.uMieCoeff.value.copy(mie.extinction)
    u.uMieChroma.value = mie.chroma
    u.uOzone.value.copy(ozone.absorption)
    u.uOzoneProfile.value.copy(ozone.profile)
    u.uMieScaleHeight.value = atmos.mieScaleHeight.scalar
    u.uMiePolarity.value.copy(mie.polarity)
    u.uMieBackPolarity.value = mie.backPolarity
    u.uMieForwardWeight.value = mie.forwardWeight
    u.uMieAlbedo.value.copy(mie.albedo)
    u.uMiePeakPolarity.value.copy(mie.peakPolarity)
    u.uMiePeakWeight.value.copy(mie.peakWeight)
    // The narrow lobe's half of the march, compiled in only for a body with one.
    const peak = Math.max(mie.peakWeight.x, mie.peakWeight.y, mie.peakWeight.z) > 0 ? 1 : 0
    const mat = this._atmMesh.material
    if (mat.defines && mat.defines.MIE_PEAK !== peak) {
      mat.defines.MIE_PEAK = peak
      mat.needsUpdate = true
    }

    if (this._lastAtmPlanet !== atmTarget) {
      this._lastAtmPlanet = atmTarget
      for (const rt of [this._transmittanceRT, this._inScatterRT, this._multiScatterRT, this._inScatterMsRT]) {
        rt?.dispose()
      }
      // Built ahead on the way (atmosphereTables, a travel's task), or now.
      let tables = this._atmAhead
      this._atmAhead = null
      if (tables?.planet !== atmTarget || !tables.inScatterMs) {
        disposeTables(tables)
        tables = {planet: atmTarget}
        while (this._stepAtmTables(tables)) {
          // the four tables, in order
        }
      }
      this._transmittanceRT = tables.transmittance
      this._inScatterRT = tables.inScatter
      this._multiScatterRT = tables.multiScatter
      this._inScatterMsRT = tables.inScatterMs
      u.tTransmittance.value = this._transmittanceRT.texture
      u.uUseTransmittanceLUT.value = 1.0
      u.tInScatter.value = this._inScatterRT.texture
      u.tMultiScatter.value = this._multiScatterRT.texture
      u.tInScatterMs.value = this._inScatterMsRT.texture
    } else if (groundAlbedoStale(atmos, groundAlbedo(atmos, atmTarget.props.albedo).toArray())) {
      // The month's ground (groundLight.js): only the tables that read it.
      this._multiScatterRT.dispose()
      this._inScatterMsRT.dispose()
      this._multiScatterRT = precomputeMultiScatter(
          this.renderer, atmos, R, this._transmittanceRT, atmTarget.props.albedo ?? 0)
      this._inScatterMsRT = precomputeInScatterMs(
          this.renderer, atmos, R, this._transmittanceRT, this._multiScatterRT)
      u.tMultiScatter.value = this._multiScatterRT.texture
      u.tInScatterMs.value = this._inScatterMsRT.texture
    }
    // Always re-enable after returning from a no-atmosphere target.
    u.uUseInScatterLUT.value = this._inScatterRT ? 1.0 : 0.0
  }


  /**
   * The next of a body's four atmosphere tables (composition.md): the
   * transmittance, the in-scatter, the light scattered more than once
   * (from the transmittance, with the body's albedo for the ground's share)
   * and the in-scatter of that.
   *
   * @param {object} tables {planet, and the tables built so far}
   * @returns {boolean} Whether there's another to build
   */
  _stepAtmTables(tables) {
    const planet = tables.planet
    const atmos = planet.props.atmosphere
    const R = planet.props.radius.scalar
    if (!tables.transmittance) {
      tables.transmittance = precomputeTransmittance(this.renderer, atmos, R)
    } else if (!tables.inScatter) {
      tables.inScatter = precomputeInScatter(this.renderer, atmos, R, tables.transmittance)
    } else if (!tables.multiScatter) {
      tables.multiScatter = precomputeMultiScatter(this.renderer, atmos, R, tables.transmittance, planet.props.albedo ?? 0)
    } else if (!tables.inScatterMs) {
      tables.inScatterMs = precomputeInScatterMs(this.renderer, atmos, R, tables.transmittance, tables.multiScatter)
    }
    return !tables.inScatterMs
  }


  /**
   * A travel's task (design/Transitions.md): the destination's atmosphere
   * prepared on the way, for the frame the pass first draws it to take.
   * First the programs, compiled off the main thread: the tables' (their
   * stand-ins, precomputeStandIns, kept until the tables are built) and the
   * pass's for this body (_compileAtmPass).  Then the four tables, one a
   * frame (it built all four at once: 100 to 270 ms on SwiftShader as Mars
   * or Earth reached 1.4 px, each compiling its program in its draw).
   *
   * @param {object} planet A body with an atmosphere
   * @returns {?object} The task, or null when its tables are in use
   */
  atmosphereTables(planet) {
    if (!planet?.props?.atmosphere || this._lastAtmPlanet === planet || !this._atmMesh) {
      return null
    }
    const atmos = planet.props.atmosphere
    let compiled = null
    return {
      name: `atmosphere:${planet.props.name}`, gpu: true, priority: 0.25,
      step: () => {
        if (this._lastAtmPlanet === planet) {
          this._disposeAtmStandIns()
          return true
        }
        if (compiled === null) {
          compiled = false
          Promise.all([this._compileAtmStandIns(atmos), this._compileAtmPass(planet)])
              .catch((err) => console.warn('[transition] compiling the atmosphere failed', err))
              .finally(() => {
                compiled = true
              })
          return false
        }
        if (!compiled) {
          return 'idle'
        }
        if (this._atmAhead?.planet !== planet) {
          disposeTables(this._atmAhead)
          this._atmAhead = {planet}
        }
        const more = this._stepAtmTables(this._atmAhead)
        if (!more) {
          this._disposeAtmStandIns()
        }
        return !more
      },
    }
  }


  /**
   * @param {object} atmos
   * @returns {Promise} The tables' programs compiled (precomputeStandIns)
   */
  _compileAtmStandIns(atmos) {
    this._disposeAtmStandIns()
    const scene = new Scene()
    const geometry = new PlaneGeometry(2, 2)
    const materials = precomputeStandIns(atmos)
    for (const material of materials) {
      const mesh = new Mesh(geometry, material)
      mesh.frustumCulled = false
      scene.add(mesh)
    }
    this._atmStandIns = {materials, geometry}
    // As the tables draw: into a float target, not the canvas.
    const target = new WebGLRenderTarget(1, 1, {type: FloatType})
    const r0 = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(target)
    const done = this.renderer.compileAsync(scene, this._atmCamera)
    this.renderer.setRenderTarget(r0)
    return done.finally(() => target.dispose())
  }


  /** Free the tables' stand-ins: their programs, unless a material uses them. */
  _disposeAtmStandIns() {
    if (this._atmStandIns) {
      this._atmStandIns.materials.forEach((m) => m.dispose())
      this._atmStandIns.geometry.dispose()
      this._atmStandIns = null
    }
  }


  /**
   * Compile the atmosphere pass's programs for a body (its MIE_PEAK, CLOUDS
   * where it has clouds, NIGHT_SKY either way), for the canvas and the
   * meter's target: the pass's material keeps each program it has built,
   * so a switch of its defines on the way in finds it.  Each was compiled
   * in the frame that first drew it, as the body came near.
   *
   * @param {object} planet
   * @returns {Promise}
   */
  _compileAtmPass(planet) {
    const mat = this._atmMesh.material
    if (!mat.defines) {
      return Promise.resolve()
    }
    const mie = mieParams(planet.props.atmosphere)
    const peak = Math.max(mie.peakWeight.x, mie.peakWeight.y, mie.peakWeight.z) > 0 ? 1 : 0
    const saved = {...mat.defines}
    const r0 = this.renderer.getRenderTarget()
    const meterTarget = this._meterRT ?? new WebGLRenderTarget(1, 1, {type: this.hdr ? FloatType : UnsignedByteType})
    const all = []
    try {
      for (const clouds of planet.props.clouds ? [0, 1] : [0]) {
        for (const night of [0, 1]) {
          Object.assign(mat.defines, {MIE_PEAK: peak, CLOUDS: clouds, NIGHT_SKY: night})
          for (const target of [null, meterTarget]) {
            this.renderer.setRenderTarget(target)
            all.push(this.renderer.compileAsync(this._atmScene, this._atmCamera))
          }
        }
      }
    } finally {
      Object.assign(mat.defines, saved)
      mat.needsUpdate = true
      this.renderer.setRenderTarget(r0)
    }
    return Promise.all(all).finally(() => {
      if (meterTarget !== this._meterRT) {
        meterTarget.dispose()
      }
    })
  }


  /**
   * Rotate camera around its local axes based on held arrow keys.
   * Up/down pitch the nose; left/right roll.  While tracking only roll.
   * The quaternion persists because we save/restore it around controls.update().
   * Speed: ~34 deg/sec at 60 fps.
   */
  _applyCameraArrowKeys() {
    const k = this._arrowKeys
    if (!k.up && !k.down && !k.left && !k.right) {
      return
    }
    const speed = 0.01 // radians per frame
    // Pitch slows with the field of view (as a drag does: zoom.js
    // fovTurnScale), or a telescope view's nose swings off the target at
    // once.  Roll turns about the view axis, so it moves the picture the
    // same way, in pixels, at any field of view: unscaled.
    const pitch = speed * fovTurnScale(this.camera.fov)
    // Tracking owns the pointing, so pitch would fight it (the target stays
    // centred); roll about the view axis doesn't move the target, and is
    // the user's.
    if (!targets.track) {
      if (k.up) {
        this.camera.rotateX(pitch)
      }
      if (k.down) {
        this.camera.rotateX(-pitch)
      }
    }
    if (k.left) {
      this.camera.rotateZ(speed)
    }
    if (k.right) {
      this.camera.rotateZ(-speed)
    }
    this.onCameraChange?.()
  }


  /**
   * Remaps zoom from linear-distance space to altitude space so the camera
   * asymptotically approaches the surface rather than passing through it.
   *
   * Linear zoom: new_dist = old_dist * factor  (passes through surface)
   * Altitude zoom: new_alt = old_alt * factor  (altitude → 0 but never negative)
   *
   * About the body the camera is at (homeBody), not the one it looks at:
   * with the Moon targeted from Earth's surface, the Moon's radius around
   * Earth's centre made zoom steps kilometres long and the near plane
   * hundreds of km, clipping Earth's sky.
   *
   * @param {number} distBefore Camera distance from controls target before update
   */
  _applyAsymptoticZoom(distBefore) {
    const targetObj = this._homeBody()
    if (!targetObj || !targetObj.props || !targetObj.props.radius) {
      return
    }
    // The ground, not the sphere: Cesium's terrain rises kilometres over
    // celestiary's sphere (Olympus Mons ~21 km), and zooming towards the
    // sphere went into it.
    const surfaceR = groundRadius(targetObj.props.radius.scalar, this.layers.groundHeight(targetObj))
    const distAfter = this.camera.position.distanceTo(this.controls.target)
    // In a seat (Scene.rideSeat) the camera's position is the seat's each
    // frame: a zoom leaves it, from where it is.
    const seated = Boolean(this.sceneManager?.seat)
    if (seated && Math.abs(distAfter - distBefore) > distBefore * SEAT_ZOOM_LEAVES) {
      this.sceneManager.leaveSeat()
    }
    const distDesired = asymptoticZoomDist(distBefore, distAfter, surfaceR + GROUND_CLEARANCE_M)
    if (distDesired !== distAfter) {
      this._zoomEye.subVectors(this.camera.position, this.controls.target)
      if (this._zoomEye.length() > 0) {
        this._zoomEye.setLength(distDesired)
        this.camera.position.copy(this.controls.target).add(this._zoomEye)
      }
      this.onCameraChange?.()
    }

    // From where the camera ends up: from the linear step before the remap,
    // one frame's near plane was sized for an altitude the zoom never
    // reached (a zoom out from the ground: ~0.25 radii, near ~160 km).
    // In a seat, among a telescope's parts, a metre off: the floor
    // (100 m on Earth) would clip it all.
    const newNear = seated && this.sceneManager.seat ? SEAT_NEAR_M : dynamicNear(Math.max(0, distDesired - surfaceR), surfaceR)
    if (newNear !== this.camera.near) {
      this.camera.near = newNear
      this.camera.updateProjectionMatrix()
    }
  }

  /**
   * Orbit-drag speed as a fraction of full, from the camera's altitude over
   * the ground of the body it is at (zoom.js rotateScale).  1 when that body
   * has no radius (a star).
   *
   * @returns {number}
   */
  orbitScale() {
    const body = this._homeBody()
    const radius = body?.props?.radius?.scalar
    if (!radius) {
      return 1
    }
    const ground = groundRadius(radius, this.layers.groundHeight(body))
    return rotateScale(this.camera.position.distanceTo(this.controls.target) - ground, radius)
  }

  /**
   * Where the zoom and the orbit drag turn about (`controls.target`), in
   * the camera platform's frame: the platform's origin, which is the body
   * the camera rides (gone to, landed, following), or, when the camera has
   * been left behind in the frame above (`f` off: the Sun's, for a planet),
   * the target body (Scene.pivotBody), where it is this frame.  Before
   * #361 the pivot was the platform's origin always, so a camera left
   * behind near Earth turned and zoomed about the Sun, 1 AU away, and one
   * wheel step threw it out of the solar system.
   */
  _updatePivot() {
    const body = this.sceneManager?.pivotBody?.() ?? null
    if (!body) {
      this._pivot.set(0, 0, 0)
      return
    }
    body.updateWorldMatrix(true, false)
    this.camera.platform.updateWorldMatrix(true, false)
    this.camera.platform.worldToLocal(body.getWorldPosition(this._pivot))
  }


  /** @returns {object|null} The body the camera is at (zoom.js homeBody) */
  _homeBody() {
    // At a catalogue star (Scene.goTo(star)) its drawn disc, so the zoom
    // approaches its surface and stops there, as at a planet; it was the
    // last body targeted, and its radius the floor (the Sun's kept the
    // camera 6 radii from Proxima, and a planet's let it into Betelgeuse).
    const scene = this.sceneManager
    if (scene?._starTarget && scene._catalogueStar && this.camera.platform.parent?.name === 'StarAnchor') {
      return scene._catalogueStar
    }
    // At a galaxy, its core, so the zoom eases into it (Scene.galaxyHome).
    const galaxy = this.camera.platform.parent?.name === 'StarAnchor' ? scene?.galaxyHome?.() : null
    if (galaxy) {
      return galaxy
    }
    // Left behind in the frame above, the body the zoom turns about
    // (_updatePivot), whose ground is the floor.
    const pivot = scene?.pivotBody?.()
    if (pivot) {
      return pivot
    }
    return homeBody(this.camera.platform.parent, targets.cur, targets.obj)
  }


  /**
   * Never below the ground: whatever moved the camera this frame (a pan
   * along the surface, a landing tween, arrow keys), lift it back to
   * GROUND_CLEARANCE_M over the ground under it, radially from the target's
   * centre.  Over Cesium terrain the camera rides over hills and mountains;
   * over celestiary's sphere it stays just over the sphere.  Not while the
   * terrain's height under the camera is still to come from a Cesium layer
   * (CesiumLayers.groundPending): a permalink restored below the sphere
   * (Valles Marineris, the Dead Sea) was lifted to the sphere before the
   * tiles were in, and stayed there, hundreds of metres over the ground.
   */
  _keepAboveGround() {
    const targetObj = this._homeBody()
    if (!targetObj?.props?.radius || (this.arController && this.arController.isActive())) {
      return
    }
    // A seat stands on its own ground (the Rubin Observatory's, from its
    // own sample of the terrain): lifting the camera off it to the
    // layer's sample under the camera left the visitor hovering.
    if (this.sceneManager?.seat) {
      return
    }
    const groundHeight = this.layers.groundHeight(targetObj)
    if (groundHeight === null && this.layers.groundPending(targetObj)) {
      return
    }
    const floor = groundRadius(targetObj.props.radius.scalar, groundHeight) + GROUND_CLEARANCE_M
    this._zoomEye.subVectors(this.camera.position, this.controls.target)
    const dist = this._zoomEye.length()
    if (dist > 0 && dist < floor) {
      this._zoomEye.setLength(floor)
      this.camera.position.copy(this.controls.target).add(this._zoomEye)
      this.onCameraChange?.()
    }
  }
}
