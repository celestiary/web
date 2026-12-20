import {
  BufferGeometry,
  ClampToEdgeWrapping,
  Data3DTexture,
  DataTexture,
  DataUtils,
  Float32BufferAttribute,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'
import {perf} from '../../perf/perf.js'
import {BLUE_NOISE_SIZE, DETAIL_SIZE, SHAPE_SIZE, blueNoise, detailNoise, shapeNoise} from './cloudNoise.js'
import {
  DIRECT_SHARE, EDDINGTON_SOURCE_SCALE, MU_SUN_MIN, cloudParams, deltaEddington, deltaScaled, deltaScaledAsymmetry,
  eddingtonGamma, phaseTable,
} from './cloudPhysics.js'
import {SUN_BELOW_HORIZON_GLSL} from '../atmos/rayEnd.js'
import {groundAlbedo, mieParams, ozoneParams} from '../atmos/AtmospherePrecompute.js'
import {CLOUD_HEIGHT_M, FAR_FIELD_FADE_M, VOLUME_FADE_M, fadeOver} from './CloudShell.js'


/**
 * Earth's volumetric clouds, up close (#169; atmos/clouds.md): a ray march
 * through the low cloud layer, seeded by the day's coverage map
 * (CloudMap.js) where the far-field shell (CloudShell.js) fades out, lit
 * by the Sun through the atmosphere's transmittance and by the sky's
 * diffuse light from its multiple-scattering table, with the cloud's own
 * multiple scattering as the delta-Eddington field of the local column
 * (cloudPhysics.js).
 *
 * The march draws at a fraction of the frame's size into a half-float
 * target of two textures: the cloud's radiance per unit of the Sun's
 * irradiance, premultiplied, with its transmittance in alpha; and the
 * cloud's mean distance along the ray with the ground's shadow under it
 * and where the ray ended.  The previous frame's result is reprojected
 * and blended in (the march's start is jittered each frame): a still view
 * accumulates toward the mean of its frames and stops changing, a moving
 * one keeps an exponential window (historyFrames).  The atmosphere pass
 * composites it, read depth-aware across the ground's silhouettes: the
 * air marched to the cloud, the cloud, and the sky beyond through the
 * cloud's transmittance (Atmosphere.js, CLOUDS).  Nothing is drawn, nor
 * costs a GL call, from above the far-field band (share), nor in the LDR
 * fallback.
 */
export default class CloudVolume {
  /**
   * @param {number} groundRadius The body's radius, metres
   * @param {object} cloudMap A CloudMap (the coverage texture)
   * @param {object} [opts]
   * @param {object} [opts.params] cloudPhysics BODY_CLOUDS entry (Earth's by default)
   * @param {boolean} [opts.generate] Build the noise textures (default: in
   *   a browser); tests skip it
   * @param {string} [opts.search] The page's query string, for the options
   * @param {Function} [opts.noiseWorker] () → the worker that builds the
   *   noise, or null to build it here (the page's: noiseWorker)
   */
  constructor(groundRadius, cloudMap, {params = cloudParams('earth'), generate = typeof requestAnimationFrame === 'function',
    search = typeof location !== 'undefined' ? location.search : '', noiseWorker = () => pageNoiseWorker(search)} = {}) {
    this.groundRadius = groundRadius
    this.cloudMap = cloudMap
    this.params = params
    this.options = cloudOptions(search)
    // The noise textures are built between frames (update); until then
    // the far-field shell stays and nothing is drawn here.
    this.ready = false
    this.status = {shapeSlices: 0, detailSlices: 0, ms: 0, frames: 0, drawn: false}
    this._shape = null
    this._detail = null
    this._steps = null
    this._noiseWorker = noiseWorker
    // The worker's noise, in until update takes it.
    this._fromWorker = null
    // The raw march, and the two resolved targets the history ping-pongs
    // between.
    this._raw = null
    this._target = [null, null]
    this._frame = 0
    this._prev = null
    // The inputs at the start of the current still run, and how many
    // frames the history stands for (historyFrames).
    this._anchor = null
    this._history = 0
    this._size = new Vector2()
    this._inverse = new Matrix4()
    this._camToBody = new Matrix4()
    this._eye = new Vector3()
    this._sun = new Vector3()
    this._viewToBody = new Matrix3()
    this._prevViewToBody = new Matrix3()
    this._prevEye = new Vector3()
    this._scene = new Scene()
    this._camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.material = newMarchMaterial(params, groundRadius, cloudMap.texture)
    const mesh = new Mesh(fullScreenTriangle(), this.material)
    mesh.frustumCulled = false
    this._scene.add(mesh)
    this.resolveMaterial = newResolveMaterial()
    this._resolveScene = new Scene()
    const resolveMesh = new Mesh(fullScreenTriangle(), this.resolveMaterial)
    resolveMesh.frustumCulled = false
    this._resolveScene.add(resolveMesh)
    if (generate && params) {
      this._startGeneration()
    }
  }


  /**
   * Begin building the noise textures: in a worker (noiseWorker.js), or
   * where there's none, a slice a step (update).
   */
  _startGeneration() {
    const worker = this._noiseWorker()
    if (worker) {
      this.status.worker = true
      requestNoise(worker).then((noise) => {
        if (!this.ready && !this._steps) {
          this._fromWorker = noise
        }
      }, (err) => {
        console.warn('[clouds] the noise worker failed; building it here', err)
        this.status.worker = false
        if (!this.ready && !this._steps) {
          this._startSlices()
        }
      })
      return
    }
    this._startSlices()
  }


  /** Begin building the noise textures here, a slice a step (update). */
  _startSlices() {
    this._shape = shapeNoise()
    this._detail = detailNoise()
    const shape = this._shape
    const detail = this._detail
    const status = this.status
    this._steps = (function* () {
      while (!shape.steps.next().done) {
        status.shapeSlices++
        yield
      }
      while (!detail.steps.next().done) {
        status.detailSlices++
        yield
      }
    })()
  }


  /**
   * Build the noise textures a little further, within a time budget: called
   * every frame (the cloud shell's preAnimCb).  Uploads them when done, or
   * when the worker's are in.
   *
   * @param {number} [budgetMs]
   */
  update(budgetMs = GENERATE_BUDGET_MS) {
    if (this.ready) {
      return
    }
    if (this._fromWorker) {
      const {shape, detail, blue} = this._fromWorker
      this._fromWorker = null
      this.status.shapeSlices = SHAPE_SIZE
      this.status.detailSlices = DETAIL_SIZE
      this._noiseReady({data: shape, size: SHAPE_SIZE}, {data: detail, size: DETAIL_SIZE}, blue)
      return
    }
    if (!this._steps) {
      return
    }
    const start = performance.now()
    let next = this._steps.next()
    while (!next.done && performance.now() - start < budgetMs) {
      next = this._steps.next()
    }
    if (next.done) {
      this._steps = null
      this._noiseReady(this._shape, this._detail, blueNoise(BLUE_NOISE_SIZE))
    }
    this.status.ms += performance.now() - start
  }


  /**
   * @param {object} shape {data, size}
   * @param {object} detail
   * @param {Uint8Array} blue The blue-noise tile
   */
  _noiseReady(shape, detail, blue) {
    const u = this.material.uniforms
    u.tShape.value = noiseTexture(shape)
    u.tDetail.value = noiseTexture(detail)
    u.tBlueNoise.value = blueNoiseTexture(blue)
    this.ready = true
    this._readyAt = performance.now()
  }


  /**
   * Build the textures now, whole, and count the volume as in: for tools
   * that render by hand (tools/parity, the probes), where waiting for the
   * frame loop's budget would take minutes on SwiftShader.
   */
  finish() {
    if (!this.ready && !this._steps && !this._fromWorker && this.status.worker) {
      // The worker's are on their way: here, at once, instead.
      this.status.worker = false
      this._startSlices()
    }
    if (this._steps || this._fromWorker) {
      this.update(Infinity)
    }
    this._readyAt = -Infinity
  }


  /**
   * How far the volume has come in, 0 to 1: nothing until its textures are
   * built, then eased in over READY_FADE_MS, so a camera already under the
   * far-field band sees the shell give way to the volume rather than one
   * replace the other in a frame.  0 for good when switched off.
   *
   * @param {number} [nowMs]
   * @returns {number}
   */
  readiness(nowMs = performance.now()) {
    if (!this.ready || this.options.off || !this.params) {
      return 0
    }
    return Math.min(Math.max((nowMs - this._readyAt) / READY_FADE_MS, 0), 1)
  }


  /**
   * How much of the clouds this volume draws, 0 to 1, against the far-field
   * shell's share (CloudShell.farFieldOpacity): the complement of the
   * shell's, over the band where the shell fades out, times its readiness
   * and the map's fade in (CloudMap.gain); nothing above the band.
   *
   * @param {number} cameraHeightM The camera's height over the ground sphere
   * @returns {number}
   */
  share(cameraHeightM) {
    return volumeShare(cameraHeightM) * this.readiness() * (this.cloudMap.gain?.() ?? 1)
  }


  /**
   * Draw the clouds for this frame, if any can show.
   *
   * @param {object} args
   * @param {object} args.renderer
   * @param {object} args.camera
   * @param {object} args.node The body's rotating node (the shell's parent)
   * @param {object} args.sceneRT The scene buffer, for its depth
   * @param {object} args.atmosphere The body's atmosphere: {atmos, transmittance,
   *   multiScatter} (its data, and the two tables' textures)
   * @param {Vector3} args.sunWorld The Sun's world position
   * @returns {{clouds: object, data: object}|null} The two textures, or null
   *   when nothing was drawn (the atmosphere pass composites nothing)
   */
  render({renderer, camera, node, sceneRT, atmosphere, sunWorld}) {
    this.status.drawn = false
    this._inverse.copy(node.matrixWorld).invert()
    camera.getWorldPosition(this._eye).applyMatrix4(this._inverse)
    const height = this._eye.length() - this.groundRadius
    const share = this.share(height)
    if (share <= 0 || !atmosphere?.transmittance || !atmosphere.multiScatter) {
      this._prev = null
      return null
    }
    const u = this.material.uniforms
    // The camera's rotation into the body frame (the node has no scale).
    this._camToBody.multiplyMatrices(this._inverse, camera.matrixWorld)
    this._viewToBody.setFromMatrix4(this._camToBody)
    this._sun.copy(sunWorld).applyMatrix4(this._inverse).normalize()
    u.uEye.value.copy(this._eye)
    // The noise's origin: the eye's position snapped to the shape's period,
    // so the noise doesn't move with it (noiseOrigin).
    noiseOrigin(this._eye, u.uNoiseOrigin.value)
    u.uSun.value.copy(this._sun)
    u.uViewToBody.value.copy(this._viewToBody)
    const p = camera.projectionMatrix.elements
    u.uProj.value.set(p[0], p[5], p[8], p[9])
    u.uNear.value = camera.near
    u.uFar.value = camera.far
    u.tDepth.value = sceneRT.depthTexture
    u.uOpacity.value = share
    const {atmos, transmittance, multiScatter} = atmosphere
    u.tTransmittance.value = transmittance.texture
    u.tMultiScatter.value = multiScatter.texture
    u.uAtmosphereRadius.value = this.groundRadius + atmos.height.scalar
    u.uRayleigh.value.set(...atmos.rayleigh)
    u.uMieCoeff.value.copy(mieParams(atmos).extinction)
    u.uOzone.value.copy(ozoneParams(atmos).absorption)
    // The ground under the cloud reflects what the cloud passes
    // (AtmospherePrecompute groundAlbedo).
    u.uGroundAlbedo.value.copy(groundAlbedo(atmos, node.props.albedo))
    // The targets, at the frame's fraction.
    renderer.getDrawingBufferSize(this._size)
    const scale = this.options.scale
    const w = Math.max(1, Math.round(this._size.x * scale))
    const h = Math.max(1, Math.round(this._size.y * scale))
    const index = this._frame % 2
    if (!this._raw || this._raw.width !== w || this._raw.height !== h) {
      this._raw?.dispose()
      this._target.forEach((t) => t?.dispose())
      this._raw = newTarget(w, h)
      this._target = [newTarget(w, h), newTarget(w, h)]
      this._prev = null
    }
    const target = this._target[index]
    const history = this._target[1 - index]
    u.uTargetSize.value.set(w, h)
    u.uFrame.value = JITTER_ORDER[this._frame % JITTER_FRAMES]
    // The raw march, then the resolve: the previous frame's result
    // reprojected through the camera's motion (the previous view, relative
    // to this eye), clipped to the raw frame's neighbourhood and blended in
    // by how many frames the history stands for (historyFrames): a still
    // view accumulates toward the mean, a changing one keeps an
    // exponential window.
    const prev = this._prev
    const temporal = !this.options.noTemporal
    const r = this.resolveMaterial.uniforms
    const inputs = {
      eye: this._eye.clone(), sun: this._sun.clone(), viewToBody: this._viewToBody.clone(), proj: u.uProj.value.clone(),
      opacity: share, map: this.cloudMap.texture?.version ?? 0, width: w, height: h, atmosphere,
    }
    const still = Boolean(prev) && Boolean(this._anchor) && inputsUnchanged(this._anchor, inputs, prev)
    this._history = historyFrames(this._history, !still, Boolean(prev))
    if (!still) {
      this._anchor = inputs
    }
    if (temporal) {
      r.tRaw.value = this._raw.textures[0]
      r.tRawData.value = this._raw.textures[1]
      r.uTargetSize.value.set(w, h)
      r.uProj.value.copy(u.uProj.value)
      r.uViewToBody.value.copy(this._viewToBody)
      if (prev) {
        r.tHistory.value = history.textures[0]
        r.tHistoryData.value = history.textures[1]
        r.uHistoryFrames.value = this._history
        r.uClipGamma.value = still ? 0 : CLIP_GAMMA
        r.uPrevEyeDelta.value.copy(this._eye).sub(prev.eye)
        r.uBodyToPrevView.value.copy(prev.viewToBody).transpose()
        r.uPrevProj.value.copy(prev.proj)
      } else {
        r.uHistoryFrames.value = 0
        r.tHistory.value = null
        r.tHistoryData.value = null
      }
    }
    const current = renderer.getRenderTarget()
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    perf.begin('clouds.volume')
    renderer.setRenderTarget(temporal ? this._raw : target)
    renderer.render(this._scene, this._camera)
    if (temporal) {
      renderer.setRenderTarget(target)
      renderer.render(this._resolveScene, this._camera)
    }
    renderer.setRenderTarget(current)
    perf.end('clouds.volume')
    renderer.autoClear = autoClear
    this._prev = inputs
    this._frame++
    this.status.frames++
    this.status.drawn = true
    this.status.history = this._history
    return {clouds: target.textures[0], data: target.textures[1], width: w, height: h}
  }
}


/**
 * How many frames the history stands for after this one: the blend's
 * weight is n / (n + 1), so a still view accumulates toward the mean of
 * its jittered frames (clouds.md, "Cost"), capped at STILL_FRAMES, where
 * the frame-to-frame change is a sample's noise over that; and a view
 * whose inputs changed keeps an exponential window of MOVING_FRAMES, which
 * a still run re-enters from where it stands (no pop: the history is
 * already converged, and the fixed weight only lets the noise back in
 * over those frames).
 *
 * @param {number} frames The frames the history stood for
 * @param {boolean} changed Whether the march's inputs changed this frame
 * @param {boolean} hasHistory Whether there is a history at all
 * @returns {number}
 */
export function historyFrames(frames, changed, hasHistory) {
  if (!hasHistory) {
    return 0
  }
  return Math.min(frames + 1, changed ? MOVING_FRAMES : STILL_FRAMES)
}


/**
 * Whether the march's inputs are the same view: the eye and the Sun in the
 * body frame, the camera's rotation and projection, the volume's share,
 * the map and the target, within what a frame can't show.  The eye and the
 * rotation are held to the run's first frame (the anchor), so a creeping
 * camera doesn't average a blurred history.  The Sun is held to the frame
 * before: at real time it drifts 15″ a second in the body frame (0.75″ a
 * frame at 20 fps), which ended every still run after a second or two and
 * dropped the history to MOVING_FRAMES (the clouds' flicker with time
 * running, #344).  Held frame to frame, the converged history lags the Sun
 * by its drift over STILL_FRAMES (at real time and 20 fps, 1.6′), which no
 * frame can show; time run fast (from about 25× at 20 fps) still changes
 * the view.
 *
 * @param {object} a The still run's first inputs
 * @param {object} b This frame's
 * @param {object} [prev] The frame before's (a, if not given)
 * @returns {boolean}
 */
export function inputsUnchanged(a, b, prev = a) {
  if (a.width !== b.width || a.height !== b.height || a.opacity !== b.opacity || a.map !== b.map || !a.proj.equals(b.proj)) {
    return false
  }
  // The atmosphere's tables (the argument is built afresh each frame).
  if (a.atmosphere.atmos !== b.atmosphere.atmos || a.atmosphere.transmittance !== b.atmosphere.transmittance ||
      a.atmosphere.multiScatter !== b.atmosphere.multiScatter) {
    return false
  }
  if (a.eye.distanceTo(b.eye) > STILL_EYE_M || prev.sun.distanceTo(b.sun) > STILL_SUN_RAD) {
    return false
  }
  const ea = a.viewToBody.elements
  const eb = b.viewToBody.elements
  for (let i = 0; i < 9; i++) {
    if (Math.abs(ea[i] - eb[i]) > STILL_ROTATION) {
      return false
    }
  }
  return true
}


/**
 * @param {number} w
 * @param {number} h
 * @returns {WebGLRenderTarget} Two half-float textures: the cloud, and its
 *   data (the distance and the shadow)
 */
function newTarget(w, h) {
  return new WebGLRenderTarget(w, h, {
    count: 2, type: HalfFloatType, depthBuffer: false, stencilBuffer: false,
    minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false,
  })
}


let noiseWorkerShared = null
let noiseRequests = 0


/**
 * @param {string} search The page's query string: `cloudWorker=0` builds
 *   the noise on the main thread, as before
 * @returns {?Worker} The page's noise worker (noiseWorker.js), made at the
 *   first ask; null where there are no workers
 */
function pageNoiseWorker(search) {
  if (noiseWorkerShared === null) {
    noiseWorkerShared = false
    if (typeof Worker === 'function' && typeof document === 'object' &&
      new URLSearchParams(search).get('cloudWorker') !== '0') {
      try {
        noiseWorkerShared = new Worker(new URL('clouds/noise-worker.js', document.baseURI).href)
      } catch {
        noiseWorkerShared = false
      }
    }
  }
  return noiseWorkerShared || null
}


/**
 * @param {object} worker
 * @returns {Promise<object>} {shape, detail, blue}: the noise's bytes
 */
export function requestNoise(worker) {
  const id = ++noiseRequests
  return new Promise((resolve, reject) => {
    const onMessage = ({data}) => {
      if (data?.id !== id) {
        return
      }
      done()
      if (data.error) {
        reject(new Error(data.error))
      } else {
        resolve(data)
      }
    }
    const onError = (event) => {
      done()
      reject(new Error(event?.message ?? 'worker failed'))
    }
    const done = () => {
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onError)
    }
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onError)
    worker.postMessage({id, shapeSize: SHAPE_SIZE, detailSize: DETAIL_SIZE, blueSize: BLUE_NOISE_SIZE})
  })
}


/** The noise generation's time budget per frame, ms. */
export const GENERATE_BUDGET_MS = 6
/** How long the volume takes to come in once its textures are built, ms. */
export const READY_FADE_MS = 1500
/** How much of the frame's width and height the march draws at, by default. */
export const DEFAULT_SCALE = 0.5
/**
 * The frames the history stands for while the view changes: the blend's
 * weight n / (n + 1) is then 0.9, an exponential window of about ten
 * frames (historyFrames).
 */
export const MOVING_FRAMES = 9
/**
 * The most frames a still view's history stands for: at the cap the
 * blend's weight is 0.992, and a frame changes the output by a sample's
 * noise over 129.
 */
export const STILL_FRAMES = 128
/**
 * The variance clip's half-width in standard deviations of the raw
 * frame's 3×3 neighbourhood (RESOLVE_FRAG), while the view changes.  A
 * still view's history is not clipped: it is valid by construction, and
 * what can change under a still camera, the surface a texel's ray ends
 * on, resets that texel's history on its own.
 */
export const CLIP_GAMMA = 1.25
/** The frames of a texel's history over which the resolve's spatial filter fades out (RESOLVE_FRAG). */
export const SPATIAL_FADE_FRAMES = 16
/**
 * What a still run tolerates: the eye (m) and the rotation (a matrix
 * element) over its whole span, the Sun (rad) from one frame to the next
 * (inputsUnchanged).
 */
export const STILL_EYE_M = 0.02
export const STILL_SUN_RAD = 1.0e-4
export const STILL_ROTATION = 2.0e-5
/** The jitter sequence's length, frames. */
export const JITTER_FRAMES = 16
/**
 * The order the cycle's starts are taken in: bit-reversed, so that any
 * JITTER_FRAMES/2 consecutive frames are themselves evenly spaced, and the
 * history's exponential window (about ten frames at HISTORY_WEIGHT) sees a
 * stratified set however the cycle falls across it; the full cycle
 * quantises a hit-or-miss ray's converged value to sixteenths.
 */
export const JITTER_ORDER = Object.freeze([0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15])
/** The most samples a ray takes, coarse and fine together. */
export const MAX_STEPS = 80
/** The farthest the march goes from the eye, metres: beyond, the air hides the cloud. */
export const MAX_DISTANCE_M = 120000
/** The shape noise repeats every this many metres; the detail noise likewise. */
export const SHAPE_SCALE_M = 12000
export const DETAIL_SCALE_M = 1500


/**
 * The origin the march samples its noise from: the eye's position in the
 * body frame, snapped to a multiple of the shape's period, which is a
 * multiple of the detail's and its octaves' (whole multiples of its
 * frequency), so the noise is the same wherever the origin falls.  Sampled
 * from the body's centre, the finest octave's coordinates reached a million
 * texels, past what a GPU's sampler holds to a fraction of a texel; near the
 * eye they stay within thousands.
 *
 * @param {Vector3} eye The eye in the body frame, metres
 * @param {Vector3} out
 * @returns {Vector3} out
 */
export function noiseOrigin(eye, out) {
  return out.set(
      Math.round(eye.x / SHAPE_SCALE_M) * SHAPE_SCALE_M,
      Math.round(eye.y / SHAPE_SCALE_M) * SHAPE_SCALE_M,
      Math.round(eye.z / SHAPE_SCALE_M) * SHAPE_SCALE_M)
}


/**
 * The volume's share of the clouds at a camera height: 0 above the
 * far-field band, coming in over the whole shell through the band's upper
 * half (CloudShell.VOLUME_FADE_M), 1 from there down; the shell then
 * leaves from under it (CloudShell.shellOpacity).
 *
 * @param {number} cameraHeightM
 * @returns {number}
 */
export function volumeShare(cameraHeightM) {
  if (cameraHeightM >= CLOUD_HEIGHT_M + FAR_FIELD_FADE_M[0]) {
    return 0
  }
  return 1 - fadeOver(cameraHeightM, VOLUME_FADE_M)
}


/**
 * The page's options for the clouds: `?clouds=off` draws no volume (the
 * shell as before, gone under 10 km), `clouds=full` marches at the frame's
 * full size, `clouds=quarter` at a quarter, `clouds=notemporal` keeps no
 * history (each frame alone, for measuring the march).  Several join with
 * commas.
 *
 * @param {string} search The query string
 * @returns {{off: boolean, scale: number, noTemporal: boolean}}
 */
export function cloudOptions(search) {
  const value = new URLSearchParams(search ?? '').get('clouds') ?? ''
  const flags = new Set(value.split(',').map((s) => s.trim()))
  let scale = DEFAULT_SCALE
  if (flags.has('full')) {
    scale = 1
  } else if (flags.has('quarter')) {
    scale = 0.25
  }
  return {off: flags.has('off'), scale, noTemporal: flags.has('notemporal')}
}


/**
 * @param {{data: Uint8Array, size: number}} noise cloudNoise's
 * @returns {Data3DTexture} Tiling, filtered
 */
function noiseTexture(noise) {
  const tex = new Data3DTexture(noise.data, noise.size, noise.size, noise.size)
  tex.format = RGBAFormat
  tex.type = UnsignedByteType
  tex.wrapS = tex.wrapT = tex.wrapR = RepeatWrapping
  tex.minFilter = tex.magFilter = LinearFilter
  tex.generateMipmaps = false
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return tex
}


/**
 * @param {object} phase A cloudPhase fixture
 * @returns {DataTexture} The peak-less phase function over the scattering
 *   angle, 0 to 180° across, one row, half-float
 */
function phaseTexture(phase) {
  const {data, width} = phaseTable(phase)
  const half = new Uint16Array(width)
  for (let i = 0; i < width; i++) {
    half[i] = DataUtils.toHalfFloat(data[i])
  }
  const tex = new DataTexture(half, width, 1, RedFormat, HalfFloatType)
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping
  tex.minFilter = tex.magFilter = LinearFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}


/**
 * @param {Uint8Array} tile cloudNoise.blueNoise's
 * @returns {DataTexture} The blue-noise tile, tiling,
 *   read by texel: the march's jitter phase per pixel
 */
function blueNoiseTexture(tile) {
  const tex = new DataTexture(tile, BLUE_NOISE_SIZE, BLUE_NOISE_SIZE, RedFormat, UnsignedByteType)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.minFilter = tex.magFilter = NearestFilter
  tex.generateMipmaps = false
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return tex
}


/** @returns {BufferGeometry} One triangle covering clip space, with its uv */
function fullScreenTriangle() {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))
  return g
}


/**
 * @param {object|null} params cloudPhysics BODY_CLOUDS entry
 * @param {number} groundRadius
 * @param {object} coverage The coverage map's texture
 * @returns {ShaderMaterial}
 */
function newMarchMaterial(params, groundRadius, coverage) {
  const phase = params?.phase
  const f = phase?.peak.share ?? 0
  const g = phase ? deltaScaledAsymmetry(phase.asymmetry, f) : 0.7
  const layer = params?.layer ?? {base: 0, top: 1, towerTop: 2}
  const albedo = params?.albedo ?? [1, 1, 1]
  const extinction = params?.extinction ?? [0, 0]
  // The Eddington closure's constants for this g: the delta-Eddington g,
  // its τ scale, its γ and the source's scale (cloudPhysics.js).
  const edd = deltaEddington(1, g)
  return new ShaderMaterial({
    name: 'cloud volume',
    glslVersion: GLSL3,
    uniforms: {
      tDepth: {value: null},
      uNear: {value: 1},
      uFar: {value: 1e15},
      uProj: {value: new Vector4(1, 1, 0, 0)},
      uViewToBody: {value: new Matrix3()},
      uEye: {value: new Vector3()},
      uNoiseOrigin: {value: new Vector3()},
      uSun: {value: new Vector3(1, 0, 0)},
      uGroundRadius: {value: groundRadius},
      uBaseRadius: {value: groundRadius + layer.base},
      uTopRadius: {value: groundRadius + layer.top},
      uTowerRadius: {value: groundRadius + layer.towerTop},
      tCoverage: {value: coverage},
      tShape: {value: null},
      tDetail: {value: null},
      tPhase: {value: phase ? phaseTexture(phase) : null},
      // With the noise (_noiseReady): the march draws nothing before.
      tBlueNoise: {value: null},
      uShapeScale: {value: SHAPE_SCALE_M},
      uDetailScale: {value: DETAIL_SCALE_M},
      // The delta-scaled extinction of the stratiform and the convective
      // cloud, per metre.
      uExtinction: {value: new Vector2(deltaScaled(extinction[0], 1, f), deltaScaled(extinction[1], 1, f))},
      uAlbedo: {value: new Vector3(...albedo)},
      // (g', 1 − g'², γ, the source scale), for the Eddington field.
      uEddington: {value: new Vector4(edd.g, edd.tau, eddingtonGamma(edd.g), EDDINGTON_SOURCE_SCALE)},
      uOpacity: {value: 0},
      tTransmittance: {value: null},
      tMultiScatter: {value: null},
      uAtmosphereRadius: {value: groundRadius + 1},
      uRayleigh: {value: new Vector3()},
      uMieCoeff: {value: new Vector3()},
      uOzone: {value: new Vector3()},
      uGroundAlbedo: {value: new Vector3()},
      uTargetSize: {value: new Vector2(1, 1)},
      uFrame: {value: 0},
      uSteps: {value: MAX_STEPS},
      uMaxDistance: {value: MAX_DISTANCE_M},
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
}


/**
 * The temporal resolve: the raw march's frame, with the previous resolved
 * frame reprojected, clipped to the raw frame's neighbourhood and blended
 * in (CloudVolume.render; clouds.md, "Cost").
 *
 * @returns {ShaderMaterial}
 */
function newResolveMaterial() {
  return new ShaderMaterial({
    name: 'cloud resolve',
    glslVersion: GLSL3,
    uniforms: {
      tRaw: {value: null},
      tRawData: {value: null},
      tHistory: {value: null},
      tHistoryData: {value: null},
      uHistoryFrames: {value: 0},
      uClipGamma: {value: CLIP_GAMMA},
      uTargetSize: {value: new Vector2(1, 1)},
      uProj: {value: new Vector4(1, 1, 0, 0)},
      uViewToBody: {value: new Matrix3()},
      uPrevEyeDelta: {value: new Vector3()},
      uBodyToPrevView: {value: new Matrix3()},
      uPrevProj: {value: new Vector4(1, 1, 0, 0)},
    },
    vertexShader: VERT,
    fragmentShader: RESOLVE_FRAG,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
}


const VERT = `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

// The resolve.  Each frame's march is one jittered sample a pixel, so at a
// cloud's edge, where a ray hits the cloud for some jitters and misses it
// for others, a frame alone is a stipple.  The history is what averages it
// out, and it is accepted here by what the raw frame's 3×3 neighbourhood
// says the pixel can be (variance clipping: Salvi 2016, "An Excursion in
// Temporal Supersampling"; Karis 2014): the neighbourhood's nine jitters
// span the edge's range, so the history passes there and the edge
// converges; in a cloud's interior the range is tight, so a stale history
// (a camera that has moved, time jumped) is pulled to the frame's values
// within a frame or two.  The first cut gated the history on its distance
// agreeing with the raw sample's, which at an edge alternates between the
// cloud's and the slab's middle, so the history was rejected exactly where
// it was needed, and the edge stippled at the frame rate.
const RESOLVE_FRAG = `
precision highp float;

in vec2 vUv;
layout(location = 0) out vec4 outCloud;
layout(location = 1) out vec4 outData;

uniform sampler2D tRaw;
uniform sampler2D tRawData;
uniform sampler2D tHistory;
uniform sampler2D tHistoryData;
// The most frames a texel's history may stand for this frame
// (CloudVolume.render: MOVING_FRAMES while the view changes, growing to
// STILL_FRAMES while it is still); 0 for no history.
uniform float uHistoryFrames;
// The clipping box's half-width in standard deviations (CLIP_GAMMA), or
// 0 for no clipping, while the view is still.
uniform float uClipGamma;
uniform vec2  uTargetSize;
uniform vec4  uProj;
uniform mat3  uViewToBody;
uniform vec3  uPrevEyeDelta;
uniform mat3  uBodyToPrevView;
uniform vec4  uPrevProj;

#define DIST_SCALE 0.001
#define MOVING_FRAMES ${MOVING_FRAMES}.0
#define SPATIAL_FADE_FRAMES ${SPATIAL_FADE_FRAMES}.0

// The history clipped to the box: toward the box's centre, to its face
// (Karis 2014), so a colour outside comes in along one line rather than
// a corner.
vec4 clipToBox(vec4 lo, vec4 hi, vec4 h) {
  vec4 centre = 0.5 * (hi + lo);
  vec4 extent = 0.5 * (hi - lo) + 1.0e-5;
  vec4 d = h - centre;
  vec4 unit = abs(d / extent);
  float farthest = max(max(unit.x, unit.y), max(unit.z, unit.w));
  return farthest > 1.0 ? centre + d / farthest : h;
}

void main() {
  vec4 raw = texture(tRaw, vUv);
  vec4 rawData = texture(tRawData, vUv);
  outCloud = raw;
  outData = rawData;
  // The resolved target's z is the frames the texel's history stands for
  // (the raw target's, the plain distance, is read from tRawData above).
  outData.z = 0.0;
  if (uHistoryFrames <= 0.0) return;

  // The neighbourhood's moments, of the cloud and of its data; and its
  // coverage-weighted distance, which the pixel reprojects by.
  vec2 texel = 1.0 / uTargetSize;
  vec4 m1 = vec4(0.0);
  vec4 m2 = vec4(0.0);
  vec2 d1 = vec2(0.0);
  vec2 d2 = vec2(0.0);
  float distSum = 0.0;
  float coverSum = 0.0;
  // The neighbourhood's mean over the texels whose ray ended where this
  // one's did (the same ground, or the sky: rawData.w), for the spatial
  // filter below.
  vec4  cSame = vec4(0.0);
  vec2  dSame = vec2(0.0);
  float wSame = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * texel;
      vec4 c = texture(tRaw, uv);
      vec4 d = texture(tRawData, uv);
      m1 += c;
      m2 += c * c;
      d1 += d.xy;
      d2 += d.xy * d.xy;
      distSum += d.x;
      coverSum += 1.0 - c.a;
      float same = abs(d.w - rawData.w) < 0.1 * max(rawData.w, 0.05) ? 1.0 : 0.0;
      cSame += same * c;
      dSame += same * d.xy;
      wSame += same;
    }
  }
  m1 /= 9.0;
  m2 /= 9.0;
  d1 /= 9.0;
  d2 /= 9.0;
  vec4 sigma = sqrt(max(m2 - m1 * m1, vec4(0.0)));
  vec2 dSigma = sqrt(max(d2 - d1 * d1, vec2(0.0)));
  float dist = (coverSum > 1.0e-3 ? distSum / coverSum : rawData.z) / DIST_SCALE;

  // Where this pixel's cloud was in the previous frame.
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 view = normalize(vec3((ndc.x + uProj.z) / uProj.x, (ndc.y + uProj.w) / uProj.y, -1.0));
  vec3 dir = normalize(uViewToBody * view);
  vec3 q = uBodyToPrevView * (dir * dist + uPrevEyeDelta);
  if (q.z >= 0.0) return;
  vec2 ndcPrev = vec2(uPrevProj.x * q.x / -q.z - uPrevProj.z, uPrevProj.y * q.y / -q.z - uPrevProj.w);
  vec2 uvPrev = ndcPrev * 0.5 + 0.5;
  if (any(lessThan(uvPrev, vec2(0.0))) || any(greaterThan(uvPrev, vec2(1.0)))) return;
  vec4 histRaw = texture(tHistory, uvPrev);
  vec4 histDataRaw = texture(tHistoryData, uvPrev);

  // The frames this texel's history stands for: one more than before, up
  // to this frame's cap, or none where the surface under the texel has
  // changed (its ray ends elsewhere: terrain tiles arriving under a still
  // camera, a silhouette crossing it), whose history is of another
  // surface.  The blend's weight n / (n + 1) is then the running mean.
  bool sameSurface = abs(histDataRaw.w - rawData.w) < 0.1 * max(rawData.w, 0.05);
  float n = sameSurface ? min(histDataRaw.z + 1.0, uHistoryFrames) : 0.0;
  float weight = n / (n + 1.0);

  // The spatial filter, while the texel's history is young (the view
  // changing, or the surface under it new): where the neighbourhood's
  // transmittance spreads (a cloud's edge, a thin veil: jittered rays
  // that hit and miss), the raw frame is taken as its 3×3 mean over the
  // texels of its own surface, so the exponential window, which passes
  // a tenth of each frame's noise, passes a third of that; in a cloud's
  // interior and the clear sky the spread is nil and the frame is its
  // own.  A still view's accumulation converges without it, and it fades
  // out over SPATIAL_FADE_FRAMES, so the converged edge is sharp.
  float spatial = clamp(1.0 - (n - MOVING_FRAMES) / SPATIAL_FADE_FRAMES, 0.0, 1.0) * smoothstep(0.08, 0.25, sigma.a);
  vec4 rawSmooth = mix(raw, cSame / wSame, spatial);
  vec2 rawDataSmooth = mix(rawData.xy, dSame / wSame, spatial);

  // The history, clipped to the box while the view changes.  A still
  // view's history is valid by construction, and the box of one jittered
  // frame's nine neighbours collapses where they all happen to miss a
  // thin veil, a few percent of its texels every frame, pulling the
  // converged value to that frame's: the paused view that kept animating.
  vec4 hist = histRaw;
  vec2 histData = histDataRaw.xy;
  if (uClipGamma > 0.0) {
    hist = clipToBox(m1 - uClipGamma * sigma, m1 + uClipGamma * sigma, histRaw);
    histData = clamp(histDataRaw.xy, d1 - uClipGamma * dSigma, d1 + uClipGamma * dSigma);
  }
  outCloud = mix(rawSmooth, hist, weight);
  outData.xy = mix(rawDataSmooth, histData, weight);
  outData.z = n;
}
`

// The march.  Body frame: the planet's centre at the origin, +Y its north
// pole, +X its prime meridian; the coverage map as CloudShell reads it.
// Distances in metres; the eye is ~6.4e6 m from the origin, within float32's
// half-metre there.
const FRAG = `
precision highp float;
precision highp sampler3D;

in vec2 vUv;
layout(location = 0) out vec4 outCloud;
layout(location = 1) out vec4 outData;

uniform sampler2D tDepth;
uniform float uNear;
uniform float uFar;
uniform vec4  uProj;
uniform mat3  uViewToBody;
uniform vec3  uEye;
uniform vec3  uNoiseOrigin;
uniform vec3  uSun;
uniform float uGroundRadius;
uniform float uBaseRadius;
uniform float uTopRadius;
uniform float uTowerRadius;
uniform sampler2D tCoverage;
uniform sampler3D tShape;
uniform sampler3D tDetail;
uniform sampler2D tPhase;
uniform sampler2D tBlueNoise;
uniform float uShapeScale;
uniform float uDetailScale;
uniform vec2  uExtinction;
uniform vec3  uAlbedo;
uniform vec4  uEddington;
uniform float uOpacity;
uniform sampler2D tTransmittance;
uniform sampler2D tMultiScatter;
uniform float uAtmosphereRadius;
uniform vec3  uRayleigh;
uniform vec3  uMieCoeff;
uniform vec3  uOzone;
uniform vec3 uGroundAlbedo;
uniform vec2  uTargetSize;
uniform float uFrame;
uniform int   uSteps;
uniform float uMaxDistance;

#define PI 3.141592653589793
#define MAX_STEPS ${MAX_STEPS}
#define JITTER_FRAMES ${JITTER_FRAMES}.0
#define BLUE_NOISE_MASK ${BLUE_NOISE_SIZE - 1}
// The coarse step's floor and ceiling and the fine step's ceiling, metres,
// the bisections that find a contact's near face within a coarse step,
// and the clear fine steps before the march goes coarse again.  The
// ceiling holds the far steps of a ray along the horizon (geometric from
// the eye: coarseStep) to what the budget reaches the slab's far end
// with: 3 km, where the clouds are 40 km off and hazed.
#define COARSE_MIN 80.0
#define COARSE_MAX 3000.0
// The distance the geometric sequence of coarse steps counts from, ahead
// of the eye, so its first step is finite for an eye inside the layer.
#define COARSE_T0 500.0
#define BISECT 3
#define FINE_MAX 60.0
#define THIN_STRETCH 4.0
#define FINE_MISSES 6
// An empty fine step's growth, to the coarse step (clouds.md, cost).
#define EMPTY_GROW 1.5
#define LIGHT_STEPS 5
#define NEAR_LIGHT 80.0
// The distance channel's unit: km, within half-float's range.
#define DIST_SCALE 0.001
#define SHADOW_STEPS 6
// The light march's reach toward the Sun, and the shadow's, metres.
#define LIGHT_REACH 6000.0
#define SHADOW_REACH 12000.0
#define MU_SUN_MIN ${MU_SUN_MIN.toFixed(3)}
#define DIRECT_SHARE ${DIRECT_SHARE.toFixed(3)}
// The coverage map's mip for the large-scale cloud (the convective share):
// level 3 of a 2560-wide map is 128 km a texel.
#define COARSE_LOD 3.0

${SUN_BELOW_HORIZON_GLSL}
vec2 rsi(vec3 r0, vec3 rd, float sr) {
  float b = dot(rd, r0);
  float c = dot(r0, r0) - sr * sr;
  float d = b * b - c;
  if (d < 0.0) return vec2(1e5, -1e5);
  float s = sqrt(d);
  return vec2(-b - s, -b + s);
}

// The coverage map's uv for a direction in the body frame (CloudShell).
vec2 mapUv(vec3 n) {
  return vec2(fract(atan(n.z, -n.x) / (2.0 * PI)), acos(clamp(n.y, -1.0, 1.0)) / PI);
}

float remap(float x, float lo, float hi, float newLo, float newHi) {
  return newLo + (newHi - newLo) * clamp((x - lo) / (hi - lo), 0.0, 1.0);
}

// The coarse step at a distance t along the ray: the geometric sequence's
// (main), between COARSE_MIN and COARSE_MAX.
float coarseStep(float t, float growth) {
  return clamp((t + COARSE_T0) * growth, COARSE_MIN, COARSE_MAX);
}

// The march's start, a fraction of a step: the pixel's blue-noise phase plus
// the frame's share of the cycle (clouds.md, the jitter).
float jitter(vec2 frag) {
  float phase = texelFetch(tBlueNoise, ivec2(frag) & BLUE_NOISE_MASK, 0).r;
  return fract(phase + (uFrame + 0.5) / JITTER_FRAMES);
}

// The cloud as one signed field, softly thresholded (clouds.md, the shape).
#define PEN_STRATUS 1.2
#define PEN_TOWER 1.4
#define MID_STRATUS 0.4
#define MID_TOWER 0.15
#define BILLOW 0.35
#define DETAIL_AMP 0.28
#define DETAIL_WARP 0.08
#define EDGE_IN 0.15
#define EDGE_OUT 0.05
#define WISP_AMP 0.12
#define DETAIL_REACH 0.2
// Worley FBM means.
#define SHAPE_WORLEY_MEAN 0.484
#define DETAIL_WORLEY_MEAN 0.495

// The threshold for the map's coverage c: the sky from above is c (clouds.md).
float coverageCurve(float c) {
  return pow(c, 1.75);
}

// Extinction at p per metre (delta-scaled), the convective share, and shape:
// over 0 where cloud may be once the detail adds (the contact goes by it).
float extinction(vec3 p, bool withDetail, out float conv, out float shape) {
  float r = length(p);
  vec3  n = p / r;
  vec2  uv = mapUv(n);
  // Level 0: no derivatives in the loop (clouds.md).
  float c = textureLod(tCoverage, uv, 0.0).r;
  conv = 0.0;
  shape = -1.0;
  if (c <= 0.0 || r < uBaseRadius) return 0.0;
  float coarse = textureLod(tCoverage, uv, COARSE_LOD).r;
  conv = smoothstep(0.7, 0.95, coarse);
  // noiseOrigin
  vec3  pn = p - uNoiseOrigin;
  vec4  s = textureLod(tShape, pn / uShapeScale, 0.0);
  float top = mix(uTopRadius, uTowerRadius, conv);
  float hf = (r - uBaseRadius) / (top - uBaseRadius);
  if (hf >= 1.0) return 0.0;
  float e = hf - mix(MID_STRATUS, MID_TOWER, conv);
  float pen = mix(PEN_STRATUS, PEN_TOWER, conv) * e * e + 0.25 * (1.0 - smoothstep(0.0, 0.12, hf));
  float worleyFbm = dot(s.gba, vec3(0.625, 0.25, 0.125)) - SHAPE_WORLEY_MEAN;
  float d = s.r - (1.0 - coverageCurve(c)) + BILLOW * worleyFbm - pen;
  shape = d + DETAIL_REACH + EDGE_OUT;
  if (shape <= 0.0) return 0.0;
  if (withDetail && d < EDGE_IN + DETAIL_REACH) {
    vec3  q = pn / uDetailScale + DETAIL_WARP * (s.gba - SHAPE_WORLEY_MEAN);
    vec4  d1 = textureLod(tDetail, q, 0.0);
    vec4  d2 = textureLod(tDetail, q * 3.0 + 0.1 * d1.gbr, 0.0);
    float f1 = dot(d1.rgb, vec3(0.625, 0.25, 0.125)) - DETAIL_WORLEY_MEAN;
    float f2 = dot(d2.rgb, vec3(0.625, 0.25, 0.125)) - DETAIL_WORLEY_MEAN;
    d += DETAIL_AMP * (f1 * (2.0 * clamp(hf * 4.0, 0.0, 1.0) - 1.0) + 0.4 * f2);
    // Wisps (clouds.md).
    if (abs(d - 0.5 * (EDGE_IN - EDGE_OUT)) < 0.5 * (EDGE_IN + EDGE_OUT) + WISP_AMP) {
      vec4 d3 = textureLod(tDetail, q * 9.0 + 0.15 * d2.brg, 0.0);
      d += WISP_AMP * (dot(d3.rgb, vec3(0.625, 0.25, 0.125)) - DETAIL_WORLEY_MEAN);
    }
  }
  return smoothstep(-EDGE_OUT, EDGE_IN, d) * mix(uExtinction.x, uExtinction.y, conv);
}

// The cloud's optical depth from p toward the Sun: LIGHT_STEPS samples of
// the shape (no detail), each twice the last's length, to the layer's exit
// or LIGHT_REACH.
float lightDepth(vec3 p, float j) {
  float reach = min(max(rsi(p, uSun, uTowerRadius).y, 0.0), LIGHT_REACH);
  // A first tap NEAR_LIGHT long through the detail, so billows shade billows.
  float conv;
  float shape;
  float near = min(NEAR_LIGHT, reach);
  float tau = extinction(p + uSun * ((0.3 + 0.4 * j) * near), true, conv, shape) * near;
  float ds = max(reach - near, 0.0) / 31.0;
  float t = near;
  for (int i = 0; i < LIGHT_STEPS; i++) {
    float step = ds * exp2(float(i));
    tau += extinction(p + uSun * (t + (0.3 + 0.4 * j) * step), false, conv, shape) * step;
    t += step;
  }
  return tau;
}

// The delta-Eddington slab (cloudPhysics.js eddingtonSlab): its
// transmittance of a beam at cosine mu, in the slab's scaled units.
float slabT(float tauE, float mu) {
  float gE = uEddington.x;
  float gamma = uEddington.z;
  mu = max(mu, MU_SUN_MIN);
  float direct = exp(-tauE / mu);
  float k = (2.0 * gamma + 1.5 * gE) * mu;
  return (1.0 + direct + k * (1.0 - direct)) / (2.0 + 2.0 * gamma * tauE);
}

// The diffuse field's source at depth tau into a slab of tauStar (both
// delta-M scaled), toward a direction of cosine muView from the vertical
// (cloudPhysics.js eddingtonSource).
float eddingtonSource(float tau, float tauStar, float muView, float mu) {
  float gE = uEddington.x;
  float scaleTau = uEddington.y;
  float gamma = uEddington.z;
  float tE = tau * scaleTau;
  float T = slabT(tauStar * scaleTau, mu);
  mu = max(mu, MU_SUN_MIN);
  float direct = exp(-tE / mu);
  float k = (2.0 * gamma + 1.5 * gE) * mu;
  float net = direct - T;
  float total = -k * direct - 2.0 * gamma * T * tE + (1.0 - T) + k;
  float i0 = total / (2.0 * PI);
  float i1 = 3.0 * net / (4.0 * PI);
  return max(i0 + gE * muView * i1, 0.0) * uEddington.w;
}

// The air's table coordinates at a height and a Sun cosine.
vec2 airUv(float h, float mu) {
  return vec2(clamp(h / (uAtmosphereRadius - uGroundRadius), 0.0, 1.0), mu * 0.5 + 0.5);
}

// The Sun's transmittance through the air to a point: the table's optical
// depths (AtmospherePrecompute), none with the Sun under its horizon.
vec3 sunThroughAir(vec3 p) {
  float r = length(p);
  // Under the sphere's horizon (rayEnd.js sunBelowHorizon: rsi's near hit
  // is float32 noise within a metre of the sphere)
  if (sunBelowHorizon(p, uSun, uGroundRadius)) return vec3(0.0);
  vec3 od = textureLod(tTransmittance, airUv(r - uGroundRadius, dot(p / r, uSun)), 0.0).rgb;
  return exp(-(uMieCoeff * od.g + uRayleigh * od.r + uOzone * od.b));
}

// The ground's shadow under the cloud at g: the cloud's optical depth
// along the Sun's path up through the layer, coarse, through the slab's
// transmittance, for the direct beam's share.
float groundShadow(vec3 g, float j) {
  float r = length(g);
  float sunUp = dot(g / r, uSun);
  if (sunUp <= 0.0) return 0.0;
  float t0 = max(rsi(g, uSun, uBaseRadius).y, 0.0);
  float t1 = min(rsi(g, uSun, uTowerRadius).y, t0 + SHADOW_REACH);
  if (t1 <= t0) return 0.0;
  float ds = (t1 - t0) / float(SHADOW_STEPS);
  float tau = 0.0;
  float conv;
  float shape;
  for (int i = 0; i < SHADOW_STEPS; i++) {
    tau += extinction(g + uSun * (t0 + (float(i) + j) * ds), false, conv, shape) * ds;
  }
  float tE = tau * uEddington.y;
  return DIRECT_SHARE * (1.0 - slabT(tE, 1.0)) * smoothstep(0.0, 0.05, sunUp);
}

void main() {
  vec2 frag = vUv * uTargetSize;
  // The view ray, from the projection (MilkyWay.js), into the body frame.
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 view = normalize(vec3((ndc.x + uProj.z) / uProj.x, (ndc.y + uProj.w) / uProj.y, -1.0));
  vec3 dir = normalize(uViewToBody * view);
  // Where the ray ends: the scene's depth (the ground, Cesium's terrain),
  // linearised as the atmosphere pass does, along the ray.
  float depthSample = texture(tDepth, vUv).r;
  float far = min(uFar, 1.0e15);
  float zNdc = depthSample * 2.0 - 1.0;
  float tMax = depthSample >= 1.0 ? 1.0e15 : (2.0 * uNear * far) / (uNear + far - zNdc * (far - uNear)) / max(-view.z, 1.0e-6);

  // Where the ray ended, in km (the sky at 1e4), for the composite's
  // depth-aware read of this target (Atmosphere.js cloudRead): the texel's
  // depth sample is at its centre, and a full-size pixel on a ridge takes
  // only the texels whose ray ended on the ridge too.
  float endKm = min(tMax, 1.0e7) * DIST_SCALE;
  outCloud = vec4(0.0, 0.0, 0.0, 1.0);
  outData = vec4(0.0, 0.0, 0.0, endKm);

  // The slab: between the base sphere and the towers' top.
  vec2 tOuter = rsi(uEye, dir, uTowerRadius);
  vec2 tInner = rsi(uEye, dir, uBaseRadius);
  float rEye = length(uEye);
  float start;
  float end;
  if (rEye < uBaseRadius) {
    start = max(tInner.y, 0.0);
    end = tOuter.y;
  } else if (rEye < uTowerRadius) {
    start = 0.0;
    end = (tInner.x > 0.0 && tInner.x < tInner.y) ? tInner.x : tOuter.y;
  } else {
    if (tOuter.x > tOuter.y || tOuter.y <= 0.0) return;
    start = max(tOuter.x, 0.0);
    end = (tInner.x > 0.0 && tInner.x < tInner.y) ? tInner.x : tOuter.y;
  }
  end = min(end, min(tMax, uMaxDistance));
  float j = jitter(frag);
  // The ground's shadow, where the ray reaches the ground.
  float shadow = 0.0;
  if (tMax < uMaxDistance) {
    shadow = groundShadow(uEye + dir * tMax, j);
  }
  if (end <= start) {
    outData = vec4(0.0, shadow * uOpacity, max(start, 1.0) * DIST_SCALE, endKm);
    return;
  }

  // The march: coarse steps through clear air, on the shape alone, and
  // fine ones with the detail through cloud (Schneider & Vos 2015): a
  // coarse step that meets cloud goes back and resumes fine, and after
  // FINE_MISSES clear fine steps the march goes coarse again.  A step
  // through cloud is a fraction of an optical depth, where one coarse
  // step would be opaque and band the cloud's face at the step.
  // The coarse step grows with the distance: a geometric sequence of
  // uSteps / 2 steps from the slab's entry to its exit (COARSE_T0 ahead of
  // the eye, for one inside the layer), between COARSE_MIN and COARSE_MAX,
  // so a cloud near the eye, large on screen, is sampled finely and a far
  // one, small and hazed, coarsely, within one budget (coarseStep).  The
  // first cut's flat step, the ray's length over the budget, was 1 km at
  // the underside of a deck 1.7 km off on a ray that left the layer 40 km
  // on, and whether the ray met the deck's wisps turned on the frame's
  // jitter: the thin veil's stipple (clouds.md, "Cost").
  float growth = exp(log((end + COARSE_T0) / (start + COARSE_T0)) / float(uSteps / 2)) - 1.0;
  float coarse = coarseStep(start, growth);
  float cosTheta = dot(dir, uSun);
  float single = texture(tPhase, vec2(acos(clamp(cosTheta, -1.0, 1.0)) / PI, 0.5)).r;
  // The Sun through the air at the ray's entry (the layer is thin against
  // the air), and the sky's diffuse light there.
  vec3  entry = uEye + dir * start;
  float hEntry = length(entry) - uGroundRadius;
  float muEntry = dot(normalize(entry), uSun);
  vec3  sunLight = sunThroughAir(entry);
  vec3  ambient = texture(tMultiScatter, airUv(hEntry, muEntry)).rgb;
  vec3  rgb = vec3(0.0);
  float T = 1.0;
  float distSum = 0.0;
  float alphaSum = 0.0;
  // The start's jitter scales every later step (the sequence is
  // geometric), so over the cycle the samples at any distance spread
  // evenly within their local step.
  float t = start + j * coarse;
  bool  isFine = false;
  float fineUntil = 0.0;
  float ds = coarse;
  int misses = 0;
  float thin = 1.0;
  float grow = 1.0;
  for (int i = 0; i < MAX_STEPS; i++) {
    if (i >= uSteps || t >= end || T < 0.005) break;
    vec3  p = uEye + dir * t;
    float conv;
    float shape;
    coarse = coarseStep(t, growth);
    // A fine step is a quarter of the coarse one, at most FINE_MAX: 1.5
    // of a stratocumulus's optical depth, so a cloud's face falls across
    // several (the march leaves a thick cloud within a few, at a
    // transmittance of 0.005).
    // The fine step stretches through thin cloud (clouds.md, cost).
    float lastDs = ds;
    ds = isFine ? min(min(coarse * 0.25, FINE_MAX * mix(THIN_STRETCH, 1.0, smoothstep(0.0, 0.33, thin))) * grow, coarse) : coarse;
    float ext = extinction(p, isFine, conv, shape);
    if (ext > 0.0 && grow > 1.0) {
      // Cloud after grown empty steps: its face by bisection, on the detail.
      float lo = t - lastDs;
      float hi = t;
      for (int b = 0; b < BISECT; b++) {
        float mid = 0.5 * (lo + hi);
        if (extinction(uEye + dir * mid, true, conv, shape) > 0.0) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      t = hi;
      grow = 1.0;
      continue;
    }
    thin = ext / mix(uExtinction.x, uExtinction.y, conv);
    if (shape > 0.0 && !isFine) {
      // Contact: the near face by bisection on the shape, then fine (clouds.md, cost).
      float lo = max(t - coarse, start);
      float hi = t;
      for (int b = 0; b < BISECT; b++) {
        float mid = 0.5 * (lo + hi);
        extinction(uEye + dir * mid, false, conv, shape);
        if (shape > 0.0) {
          hi = mid;
        } else {
          lo = mid;
        }
      }
      t = lo;
      fineUntil = hi;
      isFine = true;
      misses = 0;
      grow = 1.0;
      continue;
    }
    if (ext <= 0.0) {
      // Clear fine steps count past the contact, where the shape is clear (clouds.md, cost).
      if (isFine && t >= fineUntil && shape <= 0.5 * DETAIL_REACH && ++misses > FINE_MISSES) {
        isFine = false;
      }
      grow = isFine ? grow * EMPTY_GROW : 1.0;
    } else {
      misses = 0;
      float r = length(p);
      vec3  up = p / r;
      float mu0 = dot(up, uSun);
      float tauS = lightDepth(p, j);
      // The local column's optical depths: to the top along the vertical
      // (the Sun's path projected), and to the base (the density tapering).
      float tauA = tauS * max(mu0, MU_SUN_MIN);
      float tauB = ext * max(r - uBaseRadius, 0.0) * 0.5;
      float muView = dot(up, -dir);
      // The beam's single scattering, per unit of its irradiance; the
      // Eddington field, per unit of the beam's flux on the slab, E·μ₀.
      float src = single * exp(-tauS) + max(mu0, 0.0) * eddingtonSource(tauA, tauA + tauB, muView, mu0);
      // The diffuse light from outside the cloud: the sky's (and the
      // sunlit ground's, in Ψ) from above through the depth to the top, and
      // from below the ground's reflection of what the whole column passes,
      // through the depth to the base: under an overcast the ground is in
      // the cloud's shadow, not the Sun's.
      float tauStar = (tauA + tauB) * uEddington.y;
      vec3  fromAbove = ambient * slabT(tauA * uEddington.y, 1.0);
      vec3  fromBelow = sunLight * (uGroundAlbedo * max(mu0, 0.0) * slabT(tauStar, mu0) / PI) * slabT(tauB * uEddington.y, 1.0);
      vec3  source = uAlbedo * (src * sunLight + fromAbove + fromBelow);
      float a = 1.0 - exp(-ext * ds);
      rgb += T * a * source;
      distSum += T * a * t;
      alphaSum += T * a;
      T *= 1.0 - a;
    }
    t += ds;
  }
  // A ray that left at the transmittance floor is opaque: the sky beyond
  // it, and the Sun's disc, which is 1e9 of a sunlit white, don't show
  // through what is left of it.
  if (T < 0.005) T = 0.0;
  // The cloud's mean distance along the ray, and its coverage of the pixel
  // (1 − the transmittance, at this frame's share): the distance goes out
  // premultiplied by the coverage, so the resolve's blend over frames and
  // the composite's bilinear read across a cloud's edge both give the
  // coverage-weighted mean, as the colour's does; the plain distance (the
  // slab's middle where there is no cloud) goes with it, for the resolve to
  // reproject by.  In km: the target is half-float, whose top is 65,504.
  float coverage = (1.0 - T) * uOpacity;
  float dist = alphaSum > 0.0 ? distSum / alphaSum : 0.5 * (start + end);
  outCloud = vec4(rgb * uOpacity, 1.0 - coverage);
  outData = vec4(dist * coverage * DIST_SCALE, shadow * uOpacity, dist * DIST_SCALE, endKm);
}
`
