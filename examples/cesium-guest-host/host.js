// A standalone three.js page that hosts celestiary's Cesium guest page
// (design/CesiumGuestAPI.md): Earth from the guest, a three.js object in
// front of it (no depth compositing), the credits in a corner, painted on
// demand.  ?mode=canvas (the default) drains the guest's frame straight into
// the canvas between three's renders; ?mode=pass draws it as a pass of
// three's EffectComposer (cesiumGuestPass.js).  ?guest=<page>, ?data=<base>.

import {
  AmbientLight, BufferGeometry, Color, DirectionalLight, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial,
  PerspectiveCamera, Points, PointsMaterial, Scene, SRGBColorSpace, TorusKnotGeometry, Vector3, WebGLRenderer,
} from 'three'
// three/addons/ is three's exports' name for examples/jsm/, which the
// import resolver doesn't read.
/* eslint-disable import/no-unresolved */
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
/* eslint-enable import/no-unresolved */
import {CELESTIARY_DATA, HOSTED_GUEST, createCesiumGuestHost} from './cesiumGuestHost.js'
import {CesiumGuestPass} from './cesiumGuestPass.js'
import {ecefViewMatrix, monthBlendOf, subsolarDirection} from './cesiumGuestView.js'


const params = new URLSearchParams(location.search)
const mode = params.get('mode') === 'pass' ? 'pass' : 'canvas'
const pinned = Date.parse(params.get('time') ?? '')
const KM = 1000

// This page's world: kilometres, y up.  ECEF is metres, z up (the north
// pole), x through 0° latitude and longitude: (x, y, z) here is
// (x, -z, y) km there.
const renderToEcef = new Matrix4().set(
    KM, 0, 0, 0,
    0, 0, -KM, 0,
    0, KM, 0, 0,
    0, 0, 0, 1)
const ecefToRender = renderToEcef.clone().invert()

const renderer = new WebGLRenderer({antialias: false})
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
renderer.setSize(innerWidth, innerHeight)
renderer.outputColorSpace = SRGBColorSpace
renderer.autoClear = false
renderer.setClearColor(0x000000, 1)
document.body.appendChild(renderer.domElement)

const camera = new PerspectiveCamera(45, innerWidth / innerHeight, 1, 1e6)
// Over the Red Sea, 20,000 km out.
camera.position.set(14000, 9000, -11000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.minDistance = 6500
controls.maxDistance = 200000

// The sky behind Earth: a few stars, drawn by three.
const sky = new Scene()
sky.add(starField(1500))

// In front of Earth: a knot fixed in the camera's view, lit by the Sun.  Its
// place on screen is set as each paint's aspect has it.
const front = new Scene()
const knot = new Mesh(new TorusKnotGeometry(1, 0.32, 128, 16),
    new MeshStandardMaterial({color: new Color(0.85, 0.55, 0.2), metalness: 0.3, roughness: 0.4}))
const sun = new DirectionalLight(0xffffff, 3)
front.add(camera, sun, new AmbientLight(0xffffff, 0.15))
camera.add(knot)

const creditsEl = document.getElementById('credits')
const statusEl = document.getElementById('status')
const host = createCesiumGuestHost({
  renderer,
  guestUrl: params.get('guest') ?? HOSTED_GUEST,
  data: params.get('data') ?? CELESTIARY_DATA,
  body: params.get('body') ?? 'earth',
  onFrame: () => requestPaint(),
  onCredits: (items) => showCredits(creditsEl, items),
  onStatus: (s) => {
    statusEl.textContent = `guest ${s.guest}, ${s.tilesLoaded ? 'tiles in' : 'loading tiles'}, ${host.stats.frames} frames`
  },
  onError: (err) => {
    statusEl.textContent = String(err.message ?? err)
  },
})

let composer = null
if (mode === 'pass') {
  composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(sky, camera))
  composer.addPass(new CesiumGuestPass(host))
  const object = new RenderPass(front, camera)
  object.clear = false
  object.clearDepth = true
  composer.addPass(object)
  composer.addPass(new OutputPass())
}

let painting = false
let paints = 0


/** One frame, at the next animation frame; several asks make one. */
function requestPaint() {
  if (!painting) {
    painting = true
    requestAnimationFrame(paint)
  }
}


/**
 * Paint: the camera's view to the guest (sent when none is out), then the
 * sky, Earth (the newest guest frame, or the last corrected to the camera)
 * and the knot over it.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.guest] Draw the guest's frame (false: for comparing)
 */
function paint({guest = true} = {}) {
  painting = false
  paints++
  // To the minute: a view that changes no more often than that isn't sent
  // again for the Sun alone.
  const now = Math.floor((Number.isFinite(pinned) ? pinned : Date.now()) / 60000) * 60000
  camera.updateMatrixWorld()
  const sunDirection = subsolarDirection(now)
  host.setCamera(camera, renderToEcef, {
    size: [innerWidth, innerHeight], sunDirection, monthBlend: monthBlendOf(now),
    month: new Date(now).getUTCMonth() + 1,
  })
  // three's light shines from the Sun: against the light's travel.
  sun.position.copy(new Vector3(...sunDirection).transformDirection(ecefToRender)).negate()
  knot.position.set(camera.aspect * 2.6, -1.8, -9)
  knot.rotation.set(0.5, 0.8, 0)
  if (composer) {
    composer.passes[1].enabled = guest
    composer.render()
    return
  }
  renderer.setRenderTarget(null)
  renderer.clear()
  renderer.render(sky, camera)
  if (guest) {
    // Straight into the canvas: the frame is sRGB-encoded, as the canvas is.
    host.drain(null)
  }
  // No depth compositing: the knot is in front of everything.
  renderer.clearDepth()
  renderer.render(front, camera)
}


controls.addEventListener('change', requestPaint)
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
  composer?.setSize(innerWidth, innerHeight)
  requestPaint()
})
requestPaint()
host.ready.then(requestPaint, (err) => console.warn(err))


/**
 * Show the guest's credits with this page's own elements (never as HTML).
 *
 * @param {HTMLElement} el
 * @param {Array<{text?: string, href?: string, img?: string}>} items
 */
function showCredits(el, items) {
  el.replaceChildren(...items.map((item) => {
    const inner = item.img ? Object.assign(document.createElement('img'), {src: item.img, alt: item.text ?? ''}) :
      document.createTextNode(item.text ?? '')
    if (!item.href) {
      const span = document.createElement('span')
      span.append(inner)
      return span
    }
    const a = Object.assign(document.createElement('a'), {href: item.href, target: '_blank', rel: 'noopener noreferrer'})
    a.append(inner)
    return a
  }))
}


/**
 * @param {number} n
 * @returns {object} Points on a far sphere, seeded
 */
function starField(n) {
  let seed = 7
  const random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const positions = []
  for (let i = 0; i < n; i++) {
    const z = (2 * random()) - 1
    const a = 2 * Math.PI * random()
    const r = Math.sqrt(1 - (z * z)) * 9e5
    positions.push(r * Math.cos(a), z * 9e5, r * Math.sin(a))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  return new Points(geometry, new PointsMaterial({color: 0xffffff, size: 1.5, sizeAttenuation: false}))
}


// For checks (tools/cesium-guest/example.mjs): paint now and read the canvas
// in the same task, with or without the guest's frame.
window.exampleHost = {
  host, camera, controls, mode, ecefViewMatrix,
  get paints() {
    return paints
  },
  paintAndRead(opts) {
    paint(opts)
    return renderer.domElement.toDataURL('image/png')
  },
}
