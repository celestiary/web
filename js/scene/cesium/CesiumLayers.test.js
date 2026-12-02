import {readFileSync} from 'fs'
import {AlwaysDepth, LOD, Matrix4, Object3D, PerspectiveCamera, Vector3} from 'three'
import * as netgl from '@pablo-mayrgundter/portal-netgl/core'
import {ASTRO_UNIT_METER, DISPLAY_GAIN} from '../../shared.js'
import {exposureAt, METER_EVERY_FRAMES, nightLightRadiance} from '../exposure.js'
import {MeterCadence} from '../meterReadback.js'
import CesiumLayers, {
  BING_LOGO_SELECTOR, bingShown, bodyGain, frameEncoding, meshRange, preloadNames, tilesReady,
} from './CesiumLayers.js'
import GuestPages, {guestNear, guestOverscan, guestWait} from './guestPages.js'
import {DEFAULT_FAR, SHOW_REFINING_SHARE, applyNear, applyView, groundTop, sunlitShader, tilesDrawable} from './cesiumBody.js'
import {CESIUM_BODIES} from './bodies.js'
import {pageDepth} from '../../cesium-guest/depth.js'
import {addCredit, clearCredits, getCredits, hasCredit} from '../../credits.js'
import {SCREEN_STEP, sceneOfScreen} from '../screen.js'


describe('meshRange', () => {
  it('is where the planet LOD swaps the body mesh for its point', () => {
    const lod = new LOD()
    lod.name = 'planet LOD'
    const planet = new Object3D()
    lod.addLevel(planet, 1)
    lod.addLevel(new Object3D(), 1.5e12)
    expect(meshRange(planet)).toBe(1.5e12)
  })

  it('is 0 for a node outside a planet LOD', () => {
    expect(meshRange(new Object3D())).toBe(0)
    const other = new LOD()
    const node = new Object3D()
    other.addLevel(node, 1)
    expect(meshRange(node)).toBe(0)
  })
})


describe('preloadNames', () => {
  const body = (name, parent) => ({props: {name, parent}})

  it('is the targeted Cesium body', () => {
    expect(preloadNames(body('earth', 'sun'))).toEqual(['earth'])
  })

  it('includes the parent planet of a targeted moon', () => {
    expect(preloadNames(body('moon', 'earth'))).toEqual(['moon', 'earth'])
    expect(preloadNames(body('phobos', 'mars'))).toEqual(['mars'])
  })

  it('is empty for bodies without a Cesium layer, or no target', () => {
    expect(preloadNames(body('europa', 'jupiter'))).toEqual([])
    expect(preloadNames(null)).toEqual([])
  })
})


describe('tilesReady', () => {
  const globe = (tilesLoaded) => ({widget: {scene: {globe: {tilesLoaded}}}})
  const tiles = (tileset) => ({widget: {scene: {globe: undefined}}, tileset})

  it('is false before Cesium has rendered a frame', () => {
    expect(tilesReady(globe(true))).toBe(false)
  })

  it('follows the globe tiles (Earth)', () => {
    expect(tilesReady({...globe(false), frames: 3})).toBe(false)
    expect(tilesReady({...globe(true), frames: 3})).toBe(true)
  })

  it('follows the ion tileset tiles, and is false until it is added', () => {
    expect(tilesReady({...tiles(undefined), frames: 3})).toBe(false)
    expect(tilesReady({...tiles({tilesLoaded: false}), frames: 3})).toBe(false)
    expect(tilesReady({...tiles({tilesLoaded: true}), frames: 3})).toBe(true)
  })
})


describe('crossfade', () => {
  const layers = () => {
    const L = new CesiumLayers({})
    L._now = 1000
    return L
  }

  it('runs from 0 to 1 over a second from when the tiles were in', () => {
    const L = layers()
    L.bodies.moon = {fadeStart: 1000}
    expect(L.fadeOf('moon')).toBe(0)
    L._now = 1500
    expect(L.fadeOf('moon')).toBe(0.5)
    L._now = 4000
    expect(L.fadeOf('moon')).toBe(1)
  })

  it('is complete for a body that never faded', () => {
    expect(layers().fadeOf('earth')).toBe(1)
  })

  it('hands the atmosphere to Cesium only for an active body that draws its own', () => {
    const L = layers()
    const earth = {}
    const mars = {}
    L.bodies.earth = {fadeStart: 500}
    L.bodies.mars = {fadeStart: 500}
    const drawsItsOwn = CESIUM_BODIES.earth.atmosphere
    try {
      // No body draws Cesium's atmosphere now (HDR.md); as if Earth did.
      CESIUM_BODIES.earth.atmosphere = true
      expect(L.atmosphereShare(earth)).toBe(0)
      L.active = [{name: 'earth', node: earth}, {name: 'mars', node: mars}]
      expect(L.atmosphereShare(earth)).toBe(0.5)
      expect(L.atmosphereShare(mars)).toBe(0)
      expect(L.atmosphereShare(null)).toBe(0)
    } finally {
      CESIUM_BODIES.earth.atmosphere = drawsItsOwn
    }
    expect(L.atmosphereShare(earth)).toBe(0)
  })
})


describe('decode', () => {
  it('scales every body by DISPLAY_GAIN and its imagery against celestiary\'s texture', () => {
    expect(bodyGain('earth')).toBeCloseTo(DISPLAY_GAIN, 10)
    expect(bodyGain('mars') / bodyGain('earth')).toBeCloseTo(CESIUM_BODIES.mars.textureGain, 10)
    expect(bodyGain('moon') / bodyGain('earth')).toBeCloseTo(CESIUM_BODIES.moon.textureGain / CESIUM_BODIES.moon.imageryScale, 10)
  })

  it('reads each frame by its encoding: a tileset\'s log, a globe\'s sRGB, an old guest page\'s linear', () => {
    expect(frameEncoding(CESIUM_BODIES.moon, {})).toBe(1)
    expect(frameEncoding(CESIUM_BODIES.mars, {})).toBe(1)
    expect(frameEncoding(CESIUM_BODIES.earth, {})).toBe(2)
    expect(frameEncoding(CESIUM_BODIES.earth, {remote: true})).toBe(2)
    expect(frameEncoding(CESIUM_BODIES.earth, {remote: true, guestVersion: 4})).toBe(2)
    expect(frameEncoding(CESIUM_BODIES.earth, {remote: true, guestVersion: 3})).toBe(0)
    const {fragmentShader, uniforms} = new CesiumLayers({}).decode.material
    expect(uniforms.uEncoding.value).toBe(2)
    expect(fragmentShader).toContain('uEncoding > 1.5 ? sRGBTransferEOTF(c).rgb')
    const lights = new CesiumLayers({}).lights.material
    expect(lights.uniforms.uSrgb.value).toBe(1)
    expect(lights.fragmentShader).toContain('uSrgb > 0.5 ? sRGBTransferEOTF(c).rgb : c.rgb')
  })

  it('draws the globe over whatever its stencil admitted, depth or not', () => {
    // A depth test here failed where a line or point behind the body had
    // written a nearer depth than the decoded one, and drew it over the
    // globe (#141's review).  The stencil shell does the occlusion.
    const {material} = new CesiumLayers({}).decode
    expect(material.depthTest).toBe(true)
    expect(material.depthFunc).toBe(AlwaysDepth)
  })

  it('takes the depth from Cesium\'s depth texture, not a distance in alpha (#392)', () => {
    const {fragmentShader, uniforms} = new CesiumLayers({}).decode.material
    expect(fragmentShader).toContain('exp2(texture2D(tDepth, vUv).r * uDepth.y) - 1.0 + uDepth.x')
    expect(fragmentShader).not.toContain('decodeDistance')
    expect(uniforms.uDistanceScale).toBe(undefined)
    // Cesium's frames carry no distance stage: their alpha is coverage.
    expect(readFileSync(new URL('./cesiumBody.js', import.meta.url), 'utf8')).not.toContain('PostProcessStage')
  })
})


describe('ground height', () => {
  const setup = () => {
    const L = new CesiumLayers({})
    const moon = {}
    const earth = {}
    L.bodies.moon = {groundHeight: 4200}
    L.active = [{name: 'moon', node: moon}]
    return {L, moon, earth}
  }

  it('is the active layer\'s last sample for its body', () => {
    const {L, moon, earth} = setup()
    expect(L.groundHeight(moon)).toBe(4200)
    expect(L.groundHeight(earth)).toBe(null)
    L.active = []
    expect(L.groundHeight(moon)).toBe(null)
  })

  it('is pending while a wanted layer has no height yet, not once it has one or has failed', () => {
    const L = new CesiumLayers({useStore: {getState: () => ({bodyLayers: {}})}})
    const earth = {props: {name: 'earth'}}
    // Not loaded yet, loading, and loaded but not active: pending.
    expect(L.groundPending(earth)).toBe(true)
    L.bodies.earth = {status: 'loading'}
    expect(L.groundPending(earth)).toBe(true)
    L.bodies.earth = {status: 'ready'}
    expect(L.groundPending(earth)).toBe(true)
    // Active with a height: known.
    L.bodies.earth.groundHeight = -400
    L.active = [{name: 'earth', node: earth}]
    expect(L.groundPending(earth)).toBe(false)
    expect(L.groundHeight(earth)).toBe(-400)
    // Failed: the sphere is the ground.
    L.active = []
    L.bodies.earth = {status: 'error'}
    expect(L.groundPending(earth)).toBe(false)
    // Not wanted: celestiary's own body is chosen, or the body has no layer.
    const chosen = new CesiumLayers({useStore: {getState: () => ({bodyLayers: {earth: 'celestiary'}})}})
    expect(chosen.groundPending(earth)).toBe(false)
    expect(L.groundPending({props: {name: 'venus'}})).toBe(false)
  })

  it('is sampled no more often than every GROUND_SAMPLE_MS, and only near the surface', () => {
    const L = new CesiumLayers({})
    let height = 0
    let calls = 0
    const body = {
      Cesium: {Cartographic: class {}, Ellipsoid: {}},
      ellipsoid: {cartesianToCartographic: () => ({height})},
      widget: {scene: {camera: {position: {}}, globe: {getHeight: () => ++calls * 10}}},
    }
    L._now = 1000
    L._sampleGround(body, 'earth')
    expect(body.groundHeight).toBe(10)
    L._now = 1100
    L._sampleGround(body, 'earth')
    expect(calls).toBe(1)
    L._now = 1300
    height = 2e5
    L._sampleGround(body, 'earth')
    expect(body.groundHeight).toBe(null)
  })
})


describe('hiding the celestiary surface', () => {
  const body = () => {
    const node = new Object3D()
    const surface = new Object3D()
    surface.name = 'planet surface and guides'
    const places = new Object3D()
    node.add(surface)
    node.add(places)
    node.places = places
    return {node, surface, places}
  }

  it('hides the surface group but leaves the place labels, which draw over Cesium (#172)', () => {
    const L = new CesiumLayers({})
    const {node, surface, places} = body()
    L._hideSurface(node)
    expect(surface.visible).toBe(false)
    expect(places.visible).toBe(true)
    expect(L.hidden.has(places)).toBe(false)
  })

  it('puts the surface back, and tolerates a body without one', () => {
    const L = new CesiumLayers({})
    const {node, surface} = body()
    L._hideSurface(node)
    L._hideSurface(node)
    L._restore()
    expect(surface.visible).toBe(true)
    expect(() => L._hideSurface(new Object3D())).not.toThrow()
  })
})


describe('night lights', () => {
  // A stand-in ThreeUi, `frame` frames in, asking the meter's cadence as it does.
  const layers = (exposure, frame) => {
    const cadence = new MeterCadence()
    cadence.frame = frame
    return new CesiumLayers({renderer: {toneMappingExposure: exposure}, isMeterFrame: () => cadence.isSampleFrame()})
  }
  const body = {night: {}, nightInView: true}
  // The renderer's exposure at which the brightest light shows as half a
  // screen step (screen.js: through the tone map and the screen's encoding).
  const half = sceneOfScreen(0.5 * SCREEN_STEP) / nightLightRadiance()
  const step = half * 2

  it('are skipped with no night side in the frame, or no night layer', () => {
    expect(layers(step * 1e3, 1)._lightsShow({...body, nightInView: false})).toBe(false)
    expect(layers(step * 1e3, 1)._lightsShow({nightInView: true})).toBe(false)
  })

  it('draw where the brightest could reach half a display step', () => {
    expect(layers(step, 1)._lightsShow(body)).toBe(true)
    expect(layers(half * 1.2, 1)._lightsShow(body)).toBe(true)
  })

  it('under it, are skipped but on the frames the meter reads', () => {
    expect(layers(half * 0.8, 1)._lightsShow(body)).toBe(false)
    expect(layers(half * 0.8, METER_EVERY_FRAMES * 3)._lightsShow(body)).toBe(true)
    // By day the lights are far under it: Earth's keyed exposure, gain 1.
    expect(layers(exposureAt(ASTRO_UNIT_METER), 2)._lightsShow(body)).toBe(false)
  })

  it('draw on exactly the frames the meter samples', () => {
    // As ThreeUi: the composite asks isMeterFrame (the cadence's
    // isSampleFrame), then _meter ends the frame with advance, metering when
    // it returns true.
    const cadence = new MeterCadence()
    const L = new CesiumLayers({renderer: {toneMappingExposure: half * 0.8}, isMeterFrame: () => cadence.isSampleFrame()})
    const drawn = []
    const metered = []
    for (let f = 0; f < 4 * METER_EVERY_FRAMES; f++) {
      if (L._lightsShow(body)) {
        drawn.push(f)
      }
      if (cadence.advance()) {
        metered.push(f)
      }
    }
    expect(metered).toEqual([0, 1, 2, 3].map((k) => k * METER_EVERY_FRAMES))
    expect(drawn).toEqual(metered)
  })

  it('draw when the meter frames are unknown', () => {
    expect(new CesiumLayers({renderer: {toneMappingExposure: step * 0.4}})._lightsShow(body)).toBe(true)
  })

  it('draw New York black, not hidden, so its buildings hide the lights under them', () => {
    // Hidden, the globe's night imagery drew in the city's pixels (the day
    // frame's stencil): Black Marble's texels as blocky blue bands on its
    // facades at night's gain (CESIUM.md, "New York", the night's bands)
    const renderer = {
      toneMappingExposure: step * 1e3,
      setRenderTarget() {},
      getClearColor() {},
      getClearAlpha: () => 1,
      setClearColor() {},
      clear() {},
      resetState() {},
      render() {},
    }
    const L = new CesiumLayers({renderer, camera: new PerspectiveCamera(), isMeterFrame: () => true})
    const seen = []
    const city = {
      renderer: {show: true},
      occluding: false,
      setShown() {
        throw new Error('the city must stay drawn in the lights\' frame')
      },
      setOccluding(on) {
        this.occluding = on
      },
    }
    L._newYork = {status: 'ready', city}
    const globe = {baseColor: null, enableLighting: true}
    const night = {alpha: 1}
    const widget = {
      scene: {globe},
      imageryLayers: {length: 1, get: () => night},
      render: () => seen.push({shown: city.renderer.show, occluding: city.occluding}),
    }
    const lightsBody = {night, nightInView: true, widget, Cesium: {Color: {BLACK: 'black'}, Ellipsoid: {}},
      link: {frame: (fn) => fn()}}
    const node = new Object3D()
    node.props = {radius: {scalar: 1}}
    L.bodies.earth = lightsBody
    L._drawNightLights({}, {}, 'earth', node)
    expect(seen).toEqual([{shown: true, occluding: true}])
    expect(city.occluding).toBe(false)
    expect(city.renderer.show).toBe(true)
  })
})


describe('activation', () => {
  const planet = (name, radius, position) => {
    const lod = new LOD()
    lod.name = 'planet LOD'
    const node = new Object3D()
    node.props = {name, radius: {scalar: radius}}
    lod.addLevel(node, 1)
    lod.addLevel(new Object3D(), 1e12)
    lod.position.copy(position)
    lod.updateMatrixWorld(true)
    return node
  }
  const setup = (cameraAt, lookAt) => {
    const earth = planet('earth', 6371e3, new Vector3(0, 0, 0))
    const moon = planet('moon', 1737.4e3, new Vector3(3.844e8, 0, 0))
    const camera = new PerspectiveCamera(45, 16 / 9, 1, 1e13)
    camera.position.copy(cameraAt)
    camera.lookAt(lookAt)
    camera.updateMatrixWorld(true)
    const L = new CesiumLayers({camera, height: 837, sceneManager: {objects: {earth, moon}}})
    return {L, earth, moon}
  }

  it('drops the Moon under the horizon from Earth\'s ground, looking down', () => {
    // 7.5 km over the point facing away from the Moon, looking down at the
    // ground, which hides the Moon behind it.
    const {L, earth, moon} = setup(new Vector3(-(6371e3 + 7500), 0, 0), new Vector3(0, 0, 0))
    expect(L._visibleAt('earth', earth)).not.toBe(null)
    expect(L._visibleAt('moon', moon)).toBe(null)
  })

  it('keeps the Moon over the horizon, looking at it', () => {
    const {L, moon} = setup(new Vector3(6371e3 + 7500, 0, 0), new Vector3(3.844e8, 0, 0))
    expect(L._visibleAt('moon', moon)).not.toBe(null)
  })

  it('drops a body under MIN_PIXEL_RADIUS', () => {
    // The Moon from 1,200,000 km past it, 1.5 px in radius at 837 px; at
    // 600,000 km, 3 px.
    const far = setup(new Vector3(3.844e8 + 1.2e9, 0, 0), new Vector3(3.844e8, 0, 0))
    expect(far.L._visibleAt('moon', far.moon)).toBe(null)
    const near = setup(new Vector3(3.844e8 + 6e8, 0, 0), new Vector3(3.844e8, 0, 0))
    expect(near.L._visibleAt('moon', near.moon)).not.toBe(null)
  })
})


describe('ion requests', () => {
  const rad = (deg) => deg * Math.PI / 180
  // Cesium, as far as _requestIon and season.js addDetail use it: counts
  // what would ask ion for the imagery (a billed session).  The detail's
  // layers and their failures are season.test.js's.
  const setup = () => {
    const calls = {imagery: 0}
    const layers = []
    const imageryLayers = {add: (l, i) => layers.splice(i ?? layers.length, 0, l)}
    const Cesium = {
      createWorldImageryAsync: () => {
        calls.imagery++
        return new Promise(() => undefined)
      },
      ImageryLayer: {fromProviderAsync: () => ({errorEvent: {addEventListener: () => undefined}})},
    }
    const widget = {imageryLayers, isDestroyed: () => false, scene: {globe: {}}}
    const L = new CesiumLayers({})
    const season = {entries: [{month: 7}], ion: null}
    const body = {Cesium, widget, season, heightM: Infinity, ion: {imagery: false}}
    const at = (heightM, fov = rad(45), canvasHeight = 800) => {
      body.heightM = heightM
      L._requestIon('earth', body, fov, canvasHeight)
    }
    return {L, body, calls, layers, at}
  }

  it('asks for nothing from orbit: the landing view, 20,000 km, a telescope from the Moon', () => {
    const {calls, at} = setup()
    at(2e7)
    at(5 * 6371e3)
    at(3.78e8, rad(45))
    at(3.78e8, rad(0.01))
    at(3.78e8, rad(0.0001), 2160)
    expect(calls).toEqual({imagery: 0})
  })

  it('asks for imagery once, when low, with a detail layer for the month shown', () => {
    const {calls, layers, at} = setup()
    at(1e7)
    expect(calls).toEqual({imagery: 0})
    at(1e4)
    expect(calls).toEqual({imagery: 1})
    expect(layers).toHaveLength(1)
  })

  it('does not ask again on the way up and down', () => {
    const {calls, at} = setup()
    for (const h of [1e4, 1e7, 1e3, 3e8, 5e5, 1e4]) {
      at(h)
    }
    expect(calls).toEqual({imagery: 1})
  })

  it('asks for nothing of a body without ion (no token, or a tileset)', () => {
    const {L, body, calls} = setup()
    body.ion = null
    body.heightM = 10
    L._requestIon('earth', body, rad(45), 800)
    expect(calls).toEqual({imagery: 0})
  })
})


/**
 * @param {object} L A CesiumLayers
 * @returns {object} L, with its guest pages' (as _load gives it the first)
 */
function withGuests(L) {
  L.guests = new GuestPages(L)
  return L
}


describe('a body on a guest page (?cesium=iframe)', () => {
  const setup = () => {
    const L = withGuests(new CesiumLayers({}))
    L._viewOf = () => ({size: [480, 300], heightM: 2e7, position: [2.7e7, 0, 0]})
    const posted = []
    const body = {
      status: 'ready', remote: true, iframe: {style: {}}, waiting: null, holdUntil: 0,
      receiver: {post: (msg) => posted.push(msg)},
    }
    L.bodies.earth = body
    return {L, body, posted, earth: {name: 'earth'}}
  }

  it('is sent this frame\'s view, one in flight', () => {
    const {L, body, posted, earth} = setup()
    L._postGuestViews([{name: 'earth', node: earth}])
    expect(posted).toHaveLength(1)
    expect(posted[0].type).toBe('cesium:view')
    expect(body.waiting).toBe(posted[0].viewId)
    expect(body.iframe.style.width).toBe('480px')
    // The next frame, the view still out: none sent.
    L._postGuestViews([{name: 'earth', node: earth}])
    expect(posted).toHaveLength(1)
    // Its frame in: the next frame's goes.
    body.waiting = null
    L._postGuestViews([{name: 'earth', node: earth}])
    expect(posted).toHaveLength(2)
    expect(posted[1].viewId).toBeGreaterThan(posted[0].viewId)
  })

  it('holds the frame for the guest\'s, until the wait runs out', () => {
    const {L, body, earth} = setup()
    expect(L.awaitingGuests()).toBe(false)
    L._postGuestViews([{name: 'earth', node: earth}])
    expect(L.awaitingGuests()).toBe(true)
    // Out of time: drawn with the last frame in, the view still out.
    body.holdUntil = performance.now() - 1
    expect(L.awaitingGuests()).toBe(false)
    expect(body.waiting).not.toBe(null)
  })

  it('loads every body from a guest page of its own, Cesium not on this page', async () => {
    const L = new CesiumLayers({})
    L.guestPage = 'https://guest.example/cesium-guest.html'
    const guests = []
    L._loadGuest = (name) => {
      guests.push(name)
      return Promise.resolve()
    }
    for (const name of ['earth', 'moon', 'mars']) {
      await L._load(name)
    }
    expect(guests).toEqual(['earth', 'moon', 'mars'])
    // The guest pages' code, loaded with the first (none in the first load).
    expect(L.guests).toBeInstanceOf(GuestPages)
    expect(L.bodies.moon).toEqual({status: 'loading', guest: true})
  })

  it('falls back to Cesium on this page for a body whose guest page fails', async () => {
    const L = new CesiumLayers({})
    L.guestPage = 'https://guest.example/cesium-guest.html'
    const guests = []
    L._loadGuest = (name) => {
      guests.push(name)
      L.bodies[name] = {status: 'loading', remote: true, iframe: {remove: () => guests.push(`${name} removed`)}}
      return Promise.resolve()
    }
    await L._load('earth')
    const warn = console.warn
    console.warn = () => {}
    try {
      // It failed (its error, or no answer in time: GuestPages.load).
      L._fail('earth', new Error('no answer'))
    } finally {
      console.warn = warn
    }
    expect(guests).toEqual(['earth', 'earth removed'])
    // Gone, so the next frame loads it again, this time on this page.
    expect(L.bodies.earth).toBeUndefined()
    expect(L.guests.onPage.has('earth')).toBe(true)
    const error = console.error
    console.error = () => {}
    try {
      await L._load('earth')
    } finally {
      console.error = error
    }
    // Not the guest page again: on this page (no Cesium in tests, so it
    // fails there, and a failure on this page is an error, as before).
    expect(guests).toHaveLength(2)
    expect(L.bodies.earth.status).toBe('error')
  }, 30000)

  it('sends Earth\'s sea ice: the day this page\'s map shows (or its atlas frame\'s time), and the \'W\' setting', () => {
    const {L, body, posted} = setup()
    let shown = true
    L.ui.sceneManager = {seaIceShown: () => shown}
    const map = {status: {date: null, ready: false}}
    const earth = {name: 'earth', seaIce: {userData: {map: null}}}
    const post = () => {
      body.waiting = null
      L._postGuestViews([{name: 'earth', node: earth}])
      return posted.at(-1).view.seaIce
    }
    // Before the map's code is in, and before its first day.
    expect(post()).toEqual({day: null, atlas: null, on: true})
    earth.seaIce.userData.map = map
    expect(post()).toEqual({day: null, atlas: null, on: true})
    map.status = {date: '2026-04-14', ready: true}
    expect(post()).toEqual({day: '2026-04-14', atlas: null, on: true})
    shown = false
    expect(post()).toEqual({day: '2026-04-14', atlas: null, on: false})
    // While the clock steps the map draws the atlas's frame: its time goes too.
    map.atlasTexture = {}
    map.current = map.atlasTexture
    map.status = {...map.status, atlas: {ms: 1.75e12}}
    expect(post()).toEqual({day: '2026-04-14', atlas: 1.75e12, on: false})
    // A body without sea ice (a descriptor with none), and another body.
    expect(L.guests._seaIceView({name: 'earth'})).toBe(null)
    body.waiting = null
    L.bodies.mars = {...body, receiver: {post: (msg) => posted.push(msg)}}
    L._postGuestViews([{name: 'mars', node: {name: 'mars', seaIce: earth.seaIce}}])
    expect('seaIce' in posted.at(-1).view).toBe(false)
  })

  it('sends nothing to a guest not yet ready, nor to a body on this page', () => {
    const {L, body, posted, earth} = setup()
    body.status = 'loading'
    L._postGuestViews([{name: 'earth', node: earth}])
    L.bodies.moon = {status: 'ready'}
    L._postGuestViews([{name: 'moon', node: {}}])
    expect(posted).toHaveLength(0)
  })
})


describe('a guest page\'s night lights', () => {
  const setup = () => {
    const L = withGuests(new CesiumLayers({}))
    L._viewOf = () => ({size: [480, 300], heightM: 2e7, position: [2.7e7, 0, 0]})
    L._nightInView = () => true
    // As _lightsShow, but at any exposure.
    L._lightsShow = (b) => Boolean(b.night && b.nightInView)
    const posted = []
    const body = {
      status: 'ready', remote: true, iframe: {style: {}}, waiting: null, holdUntil: 0, night: true, parts: false,
      frames: 0, steps: {drawn: 0, inStep: 0, trips: 0, tripMs: 0},
      receiver: {post: (msg) => posted.push(msg)},
    }
    L.bodies.earth = body
    const post = () => {
      body.waiting = null
      L._postGuestViews([{name: 'earth', node: {}}])
      return posted.at(-1)
    }
    return {L, body, post}
  }

  it('are asked for once the receiver routes parts, where the guest has them', () => {
    const {L, body, post} = setup()
    // portal-netgl before 0.6.8: no beforeFrame, so never asked for.
    expect(post().lights).toBe(false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 1})
    expect(body.parts).toBe(true)
    expect(post().lights).toBe(true)
    expect(body.postedLights).toBe(true)
    // A guest without them (an older page, or their frame failed).
    body.night = false
    expect(post().lights).toBe(false)
  })

  it('land the view with their part, the day frame alone not', () => {
    const {L, body, post} = setup()
    L.guests._onPart(body, {type: 'netgl:frame-end'})
    const {viewId} = post()
    L.guests._onFrame(body, {type: 'netgl:frame-end', viewId})
    expect(body.waiting).toBe(viewId)
    expect(body.frames).toBe(0)
    L.guests._onFrame(body, {type: 'netgl:frame-end', viewId, part: 'lights'})
    expect(body.waiting).toBe(null)
    expect(body.frames).toBe(1)
  })

  it('replay into their own target, the day frame into Cesium\'s', () => {
    const fbs = new Map()
    const L = withGuests(new CesiumLayers({renderer: {properties: {get: (rt) => ({__webglFramebuffer: fbs.get(rt)})}}}))
    const day = {}
    const lights = {}
    fbs.set(day, 'day').set(lights, 'lights')
    L._cesiumTarget = () => day
    L.guests.lightsTarget = () => lights
    const body = {}
    const config = L._replayConfig(() => [480, 300], body)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 2})
    expect(config.screenFramebuffer()).toBe('day')
    expect(body.drainedLights).toBeUndefined()
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 2, part: 'lights'})
    expect(config.screenFramebuffer()).toBe('lights')
    expect(body.drainedLights).toBe(true)
    // The page's own link: no body, always Cesium's.
    expect(L._replayConfig(() => null).screenFramebuffer()).toBe('day')
  })

  it('a second frame in one drain replaces the first\'s picture, not blended over it', () => {
    // A late frame and the next land together: two day parts (and two
    // lights parts) in one drain.  The screen's clears are depth only and
    // its draws blend over, so the second part's target is cleared of the
    // first's colour, with the replay's GL state left as it was.
    const calls = []
    const state = {fb: 'replay-fb', mask: [true, false, true, true], color: [0.1, 0.2, 0.3, 0.4], scissor: true}
    const gl = {
      DRAW_FRAMEBUFFER_BINDING: 'dfb', COLOR_WRITEMASK: 'mask', COLOR_CLEAR_VALUE: 'cc', SCISSOR_TEST: 'sc',
      RASTERIZER_DISCARD: 'rd', DRAW_FRAMEBUFFER: 'DRAW', COLOR_BUFFER_BIT: 'COLOR',
      getParameter: (p) => ({dfb: state.fb, mask: [...state.mask], cc: [...state.color]})[p],
      isEnabled: (cap) => cap === 'sc' && state.scissor,
      bindFramebuffer: (_, fb) => {
        state.fb = fb
        calls.push(`bind ${fb}`)
      },
      colorMask: (...m) => {
        state.mask = m
      },
      clearColor: (...c) => {
        state.color = c
      },
      enable: (cap) => cap === 'sc' && (state.scissor = true),
      disable: (cap) => cap === 'sc' && (state.scissor = false),
      clear: () => calls.push(`clear ${state.fb} ${state.mask.join()} ${state.color.join()} ${state.scissor}`),
    }
    const fbs = new Map()
    const renderer = {getContext: () => gl, properties: {get: (rt) => ({__webglFramebuffer: fbs.get(rt)})}}
    const L = withGuests(new CesiumLayers({renderer}))
    const day = {}
    const lights = {}
    fbs.set(day, 'day').set(lights, 'lights')
    L._cesiumTarget = () => day
    L.guests.lightsTarget = () => lights
    L.guests._prepareLights = () => {}
    const body = {postedLights: true}
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 7})
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 7, part: 'emission'})
    // One frame: nothing cleared mid-replay.
    expect(calls).toEqual([])
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 8})
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 8, part: 'emission'})
    expect(calls).toEqual([
      'bind day', 'clear day true,true,true,true 0,0,0,0 false', 'bind replay-fb',
      'bind lights', 'clear lights true,true,true,true 0,0,0,0 false', 'bind replay-fb',
    ])
    // The replay's state as it set it.
    expect(state).toEqual({fb: 'replay-fb', mask: [true, false, true, true], color: [0.1, 0.2, 0.3, 0.4], scissor: true})
    // The next drain starts afresh.
    calls.length = 0
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 9})
    expect(calls).toEqual([])
  })
})


describe('a guest page\'s late frames, corrected (portal-netgl 0.6.10)', () => {
  const R = 6371000
  const setup = () => {
    const camera = new PerspectiveCamera(45, 1.6, 1, 1e9)
    camera.position.set(0, 0, 3 * R)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const L = withGuests(new CesiumLayers({camera, width: 480, height: 300}))
    const node = {matrixWorld: new Matrix4(), props: {radius: {scalar: R}}}
    return {L, camera, node}
  }
  const apply = (m, v) => [0, 1, 2, 3].map((r) => (m[r] * v[0]) + (m[4 + r] * v[1]) + (m[8 + r] * v[2]) + (m[12 + r] * v[3]))

  it('Cesium\'s view for this frame\'s camera puts the camera at the origin, looking down -z', () => {
    const {L, node} = setup()
    const V = L._ecefViewMatrix('earth', node)
    const {position} = L._viewOf('earth', node)
    const eye = apply(V, [...position, 1])
    for (const c of eye.slice(0, 3)) {
      expect(Math.abs(c)).toBeLessThan(1e-6)
    }
    // Towards the body's centre is straight ahead.
    const ahead = apply(V, [-position[0], -position[1], -position[2], 0])
    const n = Math.hypot(...ahead.slice(0, 3))
    expect(ahead[2] / n).toBeCloseTo(-1, 9)
  })

  it('no correction for the frame of the view posted this frame; the camera\'s move for an older one', () => {
    const {L, camera, node} = setup()
    const body = {name: 'earth', node, posted: 7, postedTick: 0}
    L.guests._tick = 0
    const V = L._ecefViewMatrix('earth', node)
    const P = [1, 0, 0, 0, 0, 1.6, 0, 0, 0, 0, -1, -1, 0, 0, -2, 0]
    const end = {type: 'netgl:frame-end', viewId: 7, viewMatrix: V, projectionMatrix: P}
    expect(L.guests._correction(netgl, body, 7, end)).toBe(null)
    // No view and projection (several frusta, an older page): none.
    expect(L.guests._correction(netgl, body, 6, {type: 'netgl:frame-end', viewId: 6})).toBe(null)
    // The camera turns and moves a little, and the frame is the last one again.
    camera.position.set(300, 0, 3 * R)
    camera.rotateY(0.02)
    camera.updateMatrixWorld()
    L.guests._tick = 1
    const C = L.guests._correction(netgl, body, 7, end)
    const now = {viewMatrix: L._ecefViewMatrix('earth', node), projectionMatrix: L._ecefProjection(P)}
    expect(C).toEqual(netgl.reprojection(end, now))
    expect(body.corrected).toBe(1)
  })

  it('refuses a correction too large for the shader\'s float32 (a long move), drawing the frame as it came', () => {
    const {L, camera, node} = setup()
    const body = {name: 'earth', node, posted: 7, postedTick: 0}
    L.guests._tick = 1
    // Cesium's projection low down: near 0.1 m, far all but infinite.
    const P = [1.5, 0, 0, 0, 0, 2.4, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0]
    const end = {type: 'netgl:frame-end', viewId: 7, viewMatrix: L._ecefViewMatrix('earth', node), projectionMatrix: P}
    camera.position.set(0.02 * R, 0, 3 * R)
    camera.updateMatrixWorld()
    expect(L.guests._correction(netgl, body, 7, end)).toBe(null)
    expect(body.refused).toBe(1)
  })

  it('corrects to the camera\'s projection now: a resize changes the scales, not the near and far', () => {
    const {L, camera} = setup()
    const P = [1, 0, 0, 0, 0, 1.6, 0, 0, 0, 0, -1.0000002, -1, 0, 0, -0.2, 0]
    const Q = L._ecefProjection(P)
    const y = 1 / Math.tan(camera.fov * Math.PI / 360)
    expect(Q[5]).toBeCloseTo(y, 12)
    expect(Q[0]).toBeCloseTo(y * 300 / 480, 12)
    expect([Q[10], Q[11], Q[14], Q[15]]).toEqual([P[10], P[11], P[14], P[15]])
    L.ui.height = 200
    expect(L._ecefProjection(P)[0]).toBeCloseTo(y * 200 / 480, 12)
  })

  it('waits the short wait when its last frame could be corrected to the camera, the long one when not', () => {
    const {L, node} = setup()
    L._viewOf = () => ({size: [480, 300], heightM: 2e7, position: [0, 0, 3 * R]})
    L.guests._netgl = netgl
    const body = {
      name: 'earth', status: 'ready', remote: true, iframe: {style: {}}, waiting: null, holdUntil: 0,
      receiver: {post: () => {}},
    }
    L.bodies.earth = body
    const post = () => {
      body.waiting = null
      L.guests.postViews([{name: 'earth', node}])
      // A difference of two sums on the page's clock: within its rounding.
      return body.holdUntil - body.postedAt
    }
    // No frame in yet, or one without its view and projection: the long wait.
    expect(post()).toBeCloseTo(L.guestWaitUncorrectedMs, 6)
    // A frame that can be corrected: the short one.
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 1,
      viewMatrix: L._ecefViewMatrix('earth', node), projectionMatrix: [1, 0, 0, 0, 0, 1.6, 0, 0, 0, 0, -1, -1, 0, 0, -2, 0]})
    expect(post()).toBeCloseTo(L.guestWaitMs, 6)
    expect(L.guestWaitMs).toBeLessThan(L.guestWaitUncorrectedMs)
    // Off: the long one again.
    L.guestReproject = false
    expect(post()).toBeCloseTo(L.guestWaitUncorrectedMs, 6)
  })

  describe('overscanned, when frames never wait', () => {
    const fov = 2 * Math.atan(Math.tan(45 * Math.PI / 360) * 1.6)
    const overscanSetup = () => {
      const s = setup()
      const {L} = s
      L._viewOf = () => ({size: [480, 300], heightM: 2e7, position: [0, 0, 3 * R], fov, detail: 1})
      const posted = []
      const body = {
        name: 'earth', status: 'ready', remote: true, iframe: {style: {}}, waiting: null, holdUntil: 0,
        receiver: {post: (msg) => posted.push(msg)},
      }
      L.bodies.earth = body
      return {...s, body, posted}
    }
    // A projection's x and y scales, column-major.
    const scales = (P) => [P[0], P[5]]

    it('is off by default, and on by default with ?cesiumWait=0, and off without the correction', () => {
      const {L} = overscanSetup()
      expect(L.guests.overscan()).toBe(1)
      L.guestWaitMs = 0
      expect(L.guests.overscan()).toBe(1.25)
      L.guests.overscanParam = 1
      expect(L.guests.overscan()).toBe(1)
      L.guests.overscanParam = 1.5
      L.guestWaitMs = 30
      expect(L.guests.overscan()).toBe(1.5)
      L.guestReproject = false
      expect(L.guests.overscan()).toBe(1)
    })

    it('raises the guest\'s near plane by default, waiting or not, and not without the correction', () => {
      const {L, node, posted} = overscanSetup()
      L.guestWaitMs = 30
      expect(L.guests.nearShare()).toBe(0.02)
      L.guests.postViews([{name: 'earth', node}])
      expect(posted[0].view.nearShare).toBe(0.02)
      L.guestWaitMs = 0
      expect(L.guests.nearShare()).toBe(0.02)
      L.bodies.earth.waiting = null
      L.guests.postViews([{name: 'earth', node}])
      expect(posted[1].view.nearShare).toBe(0.02)
      L.guests.nearParam = 0
      expect(L.guests.nearShare()).toBe(0)
      L.bodies.earth.waiting = null
      L.guests.postViews([{name: 'earth', node}])
      expect(posted[2].view.nearShare).toBe(null)
      L.guests.nearParam = 0.25
      L.guestWaitMs = 30
      expect(L.guests.nearShare()).toBe(0.25)
      L.guestReproject = false
      expect(L.guests.nearShare()).toBe(0)
    })

    it('posts a field a quarter wider in its tangents, at the camera\'s detail', () => {
      const {L, node, posted} = overscanSetup()
      L.guestWaitMs = 0
      L.guests.postViews([{name: 'earth', node}])
      const {view} = posted[0]
      expect(Math.tan(view.fov / 2)).toBeCloseTo(1.25 * Math.tan(fov / 2), 12)
      expect(view.detail).toBeCloseTo(1 / 1.25, 12)
      // Not overscanned: as it came.
      L.guestWaitMs = 30
      L.bodies.earth.waiting = null
      L.guests.postViews([{name: 'earth', node}])
      expect(posted[1].view.fov).toBe(fov)
      expect(posted[1].view.detail).toBe(1)
    })

    it('takes a frame drawn on time back to the camera\'s field, its depth untouched', () => {
      const {L, node, body, posted} = overscanSetup()
      L.guestWaitMs = 0
      L.guests.postViews([{name: 'earth', node}])
      const {viewId} = posted[0]
      // Cesium's projection for the posted (wider) field, near 0.1 m.
      const y = 1 / (Math.tan(posted[0].view.fov / 2) / 1.6)
      const P = [y / 1.6, 0, 0, 0, 0, y, 0, 0, 0, 0, -1.0000002, -1, 0, 0, -0.2, 0]
      const end = {type: 'netgl:frame-end', viewId, viewMatrix: L._ecefViewMatrix('earth', node), projectionMatrix: P}
      const C = L.guests._correction(netgl, body, viewId, end)
      // C·P is the camera's projection: its scales, P's near and far.
      const ix = [0, 1, 2, 3]
      const CP = ix.flatMap((c) => ix.map((r) => ix.reduce((s, k) => s + (C[(k * 4) + r] * P[(c * 4) + k]), 0)))
      const camera = L._ecefProjection(P)
      expect(scales(CP)[0]).toBeCloseTo(camera[0], 9)
      expect(scales(CP)[1]).toBeCloseTo(camera[5], 9)
      expect(CP[10]).toBeCloseTo(P[10], 9)
      expect(CP[14]).toBeCloseTo(P[14], 9)
      // On time: not counted as a late frame corrected.
      expect(body.corrected ?? 0).toBe(0)
    })

    it('scales a frame it can\'t correct (several frusta) to the camera\'s field, and nothing else', () => {
      const {L, node, body, posted} = overscanSetup()
      L.guestWaitMs = 0
      L.guests.postViews([{name: 'earth', node}])
      const {viewId} = posted[0]
      L.guests._tick++
      const C = L.guests._correction(netgl, body, viewId, {type: 'netgl:frame-end', viewId})
      const k = Math.tan(posted[0].view.fov / 2) / Math.tan(fov / 2)
      expect(C[0]).toBeCloseTo(k, 9)
      expect(C[5]).toBeCloseTo(k, 9)
      expect([C[10], C[15], C[12], C[13], C[14]]).toEqual([1, 1, 0, 0, 0])
      expect(body.uncorrectable).toBe(1)
      // Not overscanned, such a frame is drawn as it came, as before.
      L.guestWaitMs = 30
      body.waiting = null
      L.guests.postViews([{name: 'earth', node}])
      L.guests._tick++
      expect(L.guests._correction(netgl, body, posted[1].viewId, {type: 'netgl:frame-end', viewId: posted[1].viewId})).toBe(null)
    })
  })

  it('the lights part is \'emission\' (GUEST_VERSION 3) or \'lights\' (before)', () => {
    const fbs = new Map()
    const L = withGuests(new CesiumLayers({renderer: {properties: {get: (rt) => ({__webglFramebuffer: fbs.get(rt)})}}}))
    const day = {}
    const lights = {}
    fbs.set(day, 'day').set(lights, 'lights')
    L._cesiumTarget = () => day
    L.guests.lightsTarget = () => lights
    const body = {postedLights: true, waiting: 3, frames: 0, steps: {trips: 0, tripMs: 0}, postedAt: 0}
    const config = L._replayConfig(() => [480, 300], body)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 3, part: 'emission'})
    expect(config.screenFramebuffer()).toBe('lights')
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 3})
    expect(config.screenFramebuffer()).toBe('day')
    L.guests._onFrame(body, {type: 'netgl:frame-end', viewId: 3, part: 'emission'})
    expect(body.waiting).toBe(null)
  })
})


describe('New York on Earth\'s guest page', () => {
  // Over Manhattan, 3 km up (newYork.test.js's above()).
  const OVER = [1333000, -4655000, 4138000]
  const setup = () => {
    const L = withGuests(new CesiumLayers({}))
    L._viewOf = () => ({size: [480, 300], heightM: 3000, position: OVER})
    const posted = []
    const body = {
      status: 'ready', remote: true, iframe: {style: {}}, waiting: null, holdUntil: 0, steps: {},
      receiver: {post: (msg) => posted.push(msg)},
    }
    L.bodies.earth = body
    return {L, body, posted}
  }

  it('is sent the switch with each view, and its range kept for the control', () => {
    const {L, posted} = setup()
    L.newYork.enabled = true
    L._postGuestViews([{name: 'earth', node: {}}])
    expect(posted[0].nyc).toBe(true)
    expect(['show', 'keep', 'free']).toContain(L._newYorkRange)
  })

  it('mirrors the guest\'s city in the status, and frees it there', () => {
    const {L, body, posted} = setup()
    L.newYork.enabled = true
    L.guests._onMessage('earth', body, {type: 'cesium:status', newYork: 'loading'})
    expect(L._newYork).toEqual({status: 'loading', remote: true, step: null})
    L.guests._onMessage('earth', body, {type: 'cesium:status', newYork: 'loading', newYorkStep: 'compile'})
    expect(L._newYork.step).toBe('compile')
    L.guests._onMessage('earth', body, {type: 'cesium:status', newYork: 'ready'})
    L.setNewYork(false)
    expect(L._newYork).toBe(null)
    expect(posted).toContainEqual({type: 'cesium:newYork', on: false})
    // The guest's next status, before it freed the city: still none here.
    L.guests._onMessage('earth', body, {type: 'cesium:status', newYork: 'ready'})
    expect(L._newYork).toBe(null)
  })
})


describe('a guest page\'s frame that can\'t run again', () => {
  it('is kept, and drawn in a frame that drains nothing', () => {
    const L = new CesiumLayers({})
    L.guests = new GuestPages(L)
    const targets = {}
    L._cesiumTarget = (key = '_cesiumRT') => (targets[key] ??= {key})
    const copies = []
    L.guests._copy = (from, to) => copies.push(`${from.key}>${to.key}`)
    const receiver = {canRerun: true, drainedViews: []}
    const body = {name: 'mars', receiver, steps: {drawn: 0, inStep: 0}}
    // A frame that can run again: nothing kept.
    L.guests.afterDrain(body, true, false)
    expect(copies).toEqual([])
    // One that deleted objects: kept; then a frame with nothing drawn shows it.
    receiver.canRerun = false
    L.guests.afterDrain(body, true, false)
    L.guests.afterDrain(body, false, false)
    expect(copies).toEqual(['_cesiumRT>_keptRT_mars', '_keptRT_mars>_cesiumRT'])
    expect(body.steps.kept).toBe(1)
    // Unseen, nothing is copied either way.
    L.guests.afterDrain(body, false, true)
    expect(copies).toHaveLength(2)
  })
  it('with night lights, from a guest page that drains its parts together, only a frame that can\'t run again is kept', () => {
    const L = new CesiumLayers({})
    L.guests = new GuestPages(L)
    const targets = {}
    L._cesiumTarget = (key = '_cesiumRT') => (targets[key] ??= {key})
    L._prepareLights = () => {}
    L.guests._prepareLights = () => {}
    const copies = []
    L.guests._copy = (from, to) => copies.push(`${from.key}>${to.key}`)
    const receiver = {canRerun: true, drainedViews: []}
    const body = {name: 'earth', receiver, steps: {drawn: 0, inStep: 0}, postedLights: true, guestVersion: 8}
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 4, continues: true})
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 4, part: 'emission'})
    L.guests.afterDrain(body, true, false)
    expect(copies).toEqual([])
    receiver.canRerun = false
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 5, continues: true})
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 5, part: 'emission'})
    L.guests.afterDrain(body, true, false)
    expect(copies).toEqual(['_cesiumRT>_keptRT_earth'])
  })
  it('with night lights, the day frame is kept, and drawn in a drain that had only the lights (a guest page before 8)', () => {
    const L = new CesiumLayers({})
    L.guests = new GuestPages(L)
    const targets = {}
    L._cesiumTarget = (key = '_cesiumRT') => (targets[key] ??= {key})
    L._prepareLights = () => {}
    L.guests._prepareLights = () => {}
    const copies = []
    L.guests._copy = (from, to) => copies.push(`${from.key}>${to.key}`)
    const receiver = {canRerun: true, drainedViews: []}
    const body = {name: 'earth', receiver, steps: {drawn: 0, inStep: 0}, postedLights: true}
    // A drain with both parts: the day frame kept.
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 4})
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 4, part: 'emission'})
    L.guests.afterDrain(body, true, false)
    expect(copies).toEqual(['_cesiumRT>_keptRT_earth'])
    // The next drain has only the lights (the day part landed a drain
    // earlier, or the lights re-run alone): the kept day frame is drawn.
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 5, part: 'emission'})
    L.guests.afterDrain(body, true, false)
    expect(copies).toEqual(['_cesiumRT>_keptRT_earth', '_keptRT_earth>_cesiumRT'])
    // Without lights, a frame that can run again keeps nothing.
    body.postedLights = false
    L.guests.beforeDrain(body, false)
    L.guests._onPart(body, {type: 'netgl:frame-end', viewId: 6})
    L.guests.afterDrain(body, true, false)
    expect(copies).toHaveLength(2)
  })
})


describe('a guest page older than this page', () => {
  it('is said once, by its protocol, and works as it can', () => {
    const L = new CesiumLayers({})
    L.guests = new GuestPages(L, 2)
    const body = {iframe: {src: 'https://guest.example/cesium-guest.html'}, trips: []}
    const warnings = []
    const warn = console.warn
    console.warn = (...args) => warnings.push(args.join(' '))
    try {
      // #310's guest page sends no `guest`: protocol 1.
      L.guests._onMessage('earth', body, {type: 'cesium:status', tilesLoaded: true})
      L.guests._onMessage('earth', body, {type: 'cesium:status', tilesLoaded: true})
      L.guests._onMessage('moon', {iframe: {}, trips: []}, {type: 'cesium:status', guest: 2})
    } finally {
      console.warn = warn
    }
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('guest.example')
    expect(warnings[0]).toContain('protocol 1')
    expect(body.tilesLoaded).toBe(true)
  })
})


describe('a guest page\'s ground height at a landing place', () => {
  const setup = () => {
    const L = withGuests(new CesiumLayers({}))
    const posted = []
    const node = {props: {radius: {scalar: 6371000}}}
    const body = {status: 'ready', remote: true, receiver: {post: (msg) => posted.push(msg)}}
    L.bodies.earth = body
    L.active = [{name: 'earth', node}]
    return {L, body, node, posted}
  }

  it('is asked for by message, with the place on celestiary\'s sphere, and answered', async () => {
    const {L, body, node, posted} = setup()
    // Not synchronously: the guest's tiles are in its own page.
    expect(L.groundHeightAt(node, 36, -112)).toBe(null)
    const asked = L.requestGroundHeight(node, 36, -112)
    expect(posted).toHaveLength(1)
    const [msg] = posted
    expect(msg).toMatchObject({type: 'cesium:height', lat: 36, lng: -112, radius: 6371000})
    L.guests._onMessage('earth', body, {type: 'cesium:height', id: msg.id, height: 2134})
    expect(await asked).toBe(2134)
    expect(body.heights.size).toBe(0)
  })

  it('is null where no active body is on a guest page', async () => {
    const {L, node, posted} = setup()
    L.active = []
    expect(await L.requestGroundHeight(node, 0, 0)).toBe(null)
    expect(posted).toHaveLength(0)
  })
})


describe('?cesiumNear', () => {
  it('takes a share from 0 to 1, and nothing else', () => {
    expect(guestNear('0.5')).toBe(0.5)
    expect(guestNear('0')).toBe(0)
    expect(guestNear(null)).toBe(null)
    expect(guestNear('')).toBe(null)
    expect(guestNear('2')).toBe(null)
    expect(guestNear('-1')).toBe(null)
    expect(guestNear('far')).toBe(null)
  })
})


describe('applyView', () => {
  // A host that isn't celestiary may leave out far, detail and month
  // (design/CesiumGuestAPI.md): Cesium's far plane, its screen-space error, and
  // the widget's first month, which a blend of undefined months would have
  // tried to add as a layer.
  it('defaults far, detail and month for a host that sends none', () => {
    class Cartesian3 {
      constructor(x = 0, y = 0, z = 0) {
        Object.assign(this, {x, y, z})
      }
      static fromArray(a, i, out) {
        return Object.assign(out, {x: a[i], y: a[i + 1], z: a[i + 2]})
      }
      static cross(a, b, out) {
        return Object.assign(out, {x: (a.y * b.z) - (a.z * b.y), y: (a.z * b.x) - (a.x * b.z), z: (a.x * b.y) - (a.y * b.x)})
      }
    }
    const camera = {position: new Cartesian3(), direction: new Cartesian3(), up: new Cartesian3(), right: new Cartesian3(),
      frustum: {near: 0.1}, positionCartographic: {height: 2e7}}
    const entry = {month: 5, base: {ready: true, alpha: 1}, tiles: {alpha: 1}, detail: null, ready: true, shown: 1, at: 0}
    const body = {
      name: 'earth', Cesium: {Cartesian3}, month: 5, ion: null,
      widget: {scene: {camera, globe: {tilesLoaded: true}, light: {}}},
      season: {last: null, entries: [entry], detail: 0, ion: false},
    }
    applyView(body, {position: [2.6e7, 0, 0], direction: [-1, 0, 0], up: [0, 0, 1], fov: 1, size: [640, 400],
      sunDirection: [0, -1, 0], fovyRad: 0.7, heightM: 2e7})
    expect(camera.frustum.far).toBe(DEFAULT_FAR)
    expect(body.widget.scene.globe.maximumScreenSpaceError).toBe(2)
    expect(body.season.entries.map((e) => e.month)).toEqual([5])
    // Looking at the centre from over 0°, 0° with north up: east is +y.
    expect(camera.right.y).toBe(1)
  })
})


describe('applyNear', () => {
  const bodyAt = (height) => ({widget: {scene: {camera: {frustum: {near: 0.1}, positionCartographic: {height}}}}})
  const earth = {terrainTopM: 9000}

  it('raises Cesium\'s near to a share of the height over the highest ground, and puts it back', () => {
    const body = bodyAt(300e3)
    applyNear(body, earth, 0.1)
    expect(body.widget.scene.camera.frustum.near).toBe(29100)
    applyNear(body, earth, null)
    expect(body.widget.scene.camera.frustum.near).toBe(0.1)
  })

  it('caps the near Cesium fits to what it draws at the same share, and lifts the cap with it', () => {
    const body = bodyAt(3.25e6)
    applyNear(body, earth, 0.1)
    expect(body.widget.scene.maximumNearDistance).toBe(324100)
    applyNear(body, earth, null)
    expect(body.widget.scene.maximumNearDistance).toBe(Infinity)
    // Under the highest ground: Cesium's own near, and the cap at it.
    const low = bodyAt(377)
    applyNear(low, earth, 0.1)
    expect(low.widget.scene.maximumNearDistance).toBe(0.1)
  })

  it('caps without raising, for the page\'s own Cesium', () => {
    const body = bodyAt(3.25e6)
    applyNear(body, earth, null, 0.1)
    expect(body.widget.scene.camera.frustum.near).toBe(0.1)
    expect(body.widget.scene.maximumNearDistance).toBe(324100)
    applyNear(body, earth, null, 0)
    expect(body.widget.scene.maximumNearDistance).toBe(Infinity)
  })

  it('takes the highest ground the globe drew, under the body\'s highest', () => {
    const scene = (heights) => ({globe: {_surface: {_tilesToRender: heights.map((maximumHeight) =>
      ({data: {tileBoundingRegion: {maximumHeight}}}))}}})
    expect(groundTop(scene([200, 600]), 9000)).toBe(600)
    expect(groundTop(scene([9500]), 9000)).toBe(9000)
    expect(groundTop(scene([]), 9000)).toBe(9000)
    expect(groundTop(scene([200, undefined]), 9000)).toBe(9000)
    expect(groundTop({}, 22000)).toBe(22000)
    const body = bodyAt(3000)
    Object.assign(body.widget.scene, scene([600]))
    applyNear(body, earth, 0.1)
    expect(body.widget.scene.camera.frustum.near).toBe(240)
  })

  it('never lowers it: under the highest ground it stays Cesium\'s', () => {
    const body = bodyAt(377)
    applyNear(body, earth, 0.5)
    expect(body.widget.scene.camera.frustum.near).toBe(0.1)
    applyNear(body, {}, 0.5)
    expect(body.widget.scene.camera.frustum.near).toBe(0.1)
  })
})


describe('?cesiumOverscan', () => {
  it('takes a factor from 1 to 3, and nothing else', () => {
    expect(guestOverscan('1.25')).toBe(1.25)
    expect(guestOverscan('1')).toBe(1)
    expect(guestOverscan(null)).toBe(null)
    expect(guestOverscan('')).toBe(null)
    expect(guestOverscan('0.5')).toBe(null)
    expect(guestOverscan('4')).toBe(null)
    expect(guestOverscan('wide')).toBe(null)
  })
})


describe('?cesiumWait', () => {
  it('takes 0 as never waiting, and nothing else that isn\'t ms', () => {
    expect(guestWait('0')).toBe(0)
    expect(guestWait('45')).toBe(45)
    expect(guestWait(null)).toBe(null)
    expect(guestWait('')).toBe(null)
    expect(guestWait('soon')).toBe(null)
    expect(guestWait('-5')).toBe(null)
  })
})


describe('Cesium\'s exact depth (GuestPages.depthOf, depth.js pageDepth; design/NewYorkPeer.md)', () => {
  // A perspective projection's z row for near and far, column-major.
  const projection = (n, f) => {
    const p = new Array(16).fill(0)
    p[10] = -(f + n) / (f - n)
    p[14] = -2 * f * n / (f - n)
    p[11] = -1
    return p
  }
  const setup = () => {
    const L = withGuests(new CesiumLayers({}))
    const textures = new Map([[3, {gl: 'depth texture'}]])
    const body = {remote: true, depthTexture: 3, lastView: {projectionMatrix: projection(0.1, 26000.5)},
      receiver: {replay: {handleOf: (id) => textures.get(id) ?? null}}}
    return {L, body, textures}
  }

  it('is the texture the guest named, with its frame\'s near and log range', () => {
    const {L, body} = setup()
    const d = L.guests.depthOf(body)
    expect(d.texture).toEqual({gl: 'depth texture'})
    expect(d.near).toBeCloseTo(0.1, 9)
    expect(d.logRange).toBeCloseTo(Math.log2(26000.5 - 0.1 + 1), 6)
    // Its inverse of Cesium's log depth gives back the distance along the axis.
    const w = 12016.27
    const z = Math.log2(w - 0.1 + 1) / d.logRange
    expect((2 ** (z * d.logRange)) - 1 + d.near).toBeCloseTo(w, 6)
  })

  it('is none without an id, a projection (several frusta), or a texture the replay knows', () => {
    const {L, body} = setup()
    expect(L.guests.depthOf({...body, depthTexture: null})).toBe(null)
    expect(L.guests.depthOf({...body, lastView: null})).toBe(null)
    expect(L.guests.depthOf({...body, depthTexture: 9})).toBe(null)
    // A receiver before portal-netgl 0.6.12 has no handleOf.
    expect(L.guests.depthOf({...body, receiver: {replay: {}}})).toBe(null)
  })

  it('from Cesium on this page: its depth texture by the recorder\'s id, and its one frustum', () => {
    const texture = {_texture: {gl: 'shadow texture'}}
    const scene = {
      frustumCommandsList: [{near: 0.1, far: 26000.5}],
      _environmentState: {useGlobeDepthFramebuffer: true},
      _view: {globeDepth: {colorFramebufferManager: {getDepthStencilTexture: () => texture}}},
    }
    const core = {idOf: (t) => (t === texture._texture ? 3 : null)}
    const replay = {handleOf: (id) => (id === 3 ? {gl: 'depth texture'} : null)}
    const d = pageDepth(scene, core, replay)
    expect(d.texture).toEqual({gl: 'depth texture'})
    expect(d.near).toBe(0.1)
    expect(d.logRange).toBeCloseTo(Math.log2(26000.5 - 0.1 + 1), 9)
    // Several frusta, no core or replay, a texture the replay doesn't know: none.
    expect(pageDepth({...scene, frustumCommandsList: [{near: 0.1, far: 1e8}, {near: 1e8, far: 1e17}]}, core, replay)).toBe(null)
    expect(pageDepth(scene, null, replay)).toBe(null)
    expect(pageDepth(scene, core, {})).toBe(null)
    expect(pageDepth(scene, {idOf: () => 9}, replay)).toBe(null)
    // CesiumLayers asks the page's body's link for it.
    const L = new CesiumLayers({})
    expect(L._exactDepth({widget: {scene}, guest: {core}, link: {replay}}).texture).toEqual({gl: 'depth texture'})
    expect(L._exactDepth({widget: {scene}})).toBe(null)
  })

  it('is written at any height where the frame has it, else the ground sphere\'s depth', () => {
    const L = new CesiumLayers({})
    L.bodies.earth = {heightM: 4e5, exactDepth: {near: 0.1, logRange: 20}}
    // From orbit, which before #392's phase 2 took the sphere's depth (8 bits of distance were too coarse).
    expect(L._terrainDepth('earth')).toBe(true)
    L.bodies.earth.heightM = 3e7
    expect(L._terrainDepth('earth')).toBe(true)
    // Not during the crossfade, while celestiary's surface is drawn over it.
    L.bodies.earth.fadeStart = L._now
    expect(L._terrainDepth('earth')).toBe(false)
    delete L.bodies.earth.fadeStart
    // Without Cesium's depth (several frusta, an older guest page), not even low down: the sphere's.
    L.bodies.earth = {heightM: 300, exactDepth: null}
    expect(L._terrainDepth('earth')).toBe(false)
  })

  it('is taken from the guest\'s status', () => {
    const {L} = setup()
    const body = {trips: [], iframe: {}}
    L.guests._onMessage('earth', body, {type: 'cesium:status', tilesLoaded: true, guest: 7, depthTexture: 5})
    expect(body.depthTexture).toBe(5)
    L.guests._onMessage('earth', body, {type: 'cesium:status', tilesLoaded: true, guest: 6})
    expect(body.depthTexture).toBe(null)
  })
})


describe('a guest page\'s round trips, split', () => {
  it('into the view\'s way in, the guest\'s frame and the way back, on the shared clock', () => {
    const L = withGuests(new CesiumLayers({}))
    const origin = performance.timeOrigin
    const body = {remote: true, origin: 'https://guest.example', frames: 3, steps: {drawn: 4, inStep: 3}, trips: [],
      trip: {viewId: 7, postedAt: 1000, landed: 1012}}
    L.bodies.earth = body
    // In 2 ms after the post, a 7 ms frame, so 3 ms back.
    L.guests._splitTrip(body, {viewId: 7, timing: {receivedAt: origin + 1002, renderMs: 7}})
    expect(body.trips).toHaveLength(1)
    const [t] = body.trips
    expect(t.tripMs).toBe(12)
    expect(t.toGuestMs).toBeCloseTo(2, 6)
    expect(t.guestMs).toBe(7)
    expect(t.backMs).toBeCloseTo(3, 6)
    expect(body.trip).toBe(null)
    L.noteWait(5)
    L.noteWait(9)
    const [stats] = L.guestStats()
    expect(stats).toMatchObject({name: 'earth', origin: 'https://guest.example', frames: 3, inStep: 0.75, n: 1})
    expect(stats.guestMs).toEqual({mean: 7, p95: 7})
    expect(stats.waitMs).toEqual({mean: 7, p95: 9})
  })

  it('splits the guest\'s frame into Cesium\'s render and its post, and the way back by this page\'s own work', () => {
    // #312, #313.  Posted at 1000, held (this page idle) from 1006, in at
    // 1012: the guest got it at 1002 and took 7 ms (5 Cesium, 1.5 posting),
    // so its frame was posted at 1009, waited 0 ms for this page (idle since
    // 1006), and took 3 ms to come in.
    const L = withGuests(new CesiumLayers({}))
    const origin = performance.timeOrigin
    const body = {remote: true, steps: {drawn: 1, inStep: 1}, frames: 1, trips: [],
      trip: {viewId: 7, postedAt: 1000, landed: 1012, heldAt: 1006}}
    L.bodies.earth = body
    L.guests._splitTrip(body, {viewId: 7, timing: {receivedAt: origin + 1002, renderMs: 7, cesiumMs: 5, postMs: 1.5}})
    expect(body.trips[0]).toMatchObject({cesiumMs: 5, postMs: 1.5})
    expect(body.trips[0].hostBusyMs).toBeCloseTo(0, 6)
    // A frame done before this page went idle (held from 1011): it waited
    // 2 of its 3 ms back for this page's own work.
    body.trip = {viewId: 8, postedAt: 1000, landed: 1012, heldAt: 1011}
    L.guests._splitTrip(body, {viewId: 8, timing: {receivedAt: origin + 1002, renderMs: 7, cesiumMs: 5, postMs: 1.5}})
    expect(body.trips[1].hostBusyMs).toBeCloseTo(2, 6)
    // Not held (drawn after the wait ran out), or an older guest page: none.
    body.trip = {viewId: 9, postedAt: 1000, landed: 1012, heldAt: null}
    L.guests._splitTrip(body, {viewId: 9, timing: {receivedAt: origin + 1002, renderMs: 7}})
    expect(body.trips[2]).toMatchObject({hostBusyMs: null, cesiumMs: null, postMs: null})
    const [stats] = L.guestStats()
    expect(stats.cesiumMs).toEqual({mean: 5, p95: 5})
    expect(stats.postMs).toEqual({mean: 1.5, p95: 1.5})
    expect(stats.hostBusyMs.p95).toBeCloseTo(2, 6)
  })

  it('takes a status only for the frame it follows', () => {
    const L = withGuests(new CesiumLayers({}))
    const body = {remote: true, steps: {drawn: 0, inStep: 0}, trips: [], trip: {viewId: 7, postedAt: 0, landed: 5}}
    L.guests._splitTrip(body, {viewId: 6, timing: {receivedAt: 1, renderMs: 1}})
    L.guests._splitTrip(body, {viewId: 7})
    expect(body.trips).toHaveLength(0)
    expect(new CesiumLayers({}).guestStats()).toEqual([])
  })
})


describe('credits in the footer', () => {
  afterEach(() => clearCredits())

  it('puts Cesium\'s credits in while a body\'s ground is in view, and takes them out after', () => {
    const L = new CesiumLayers({})
    const earthCredits = {style: {}}
    L.credits = {id: 'cesium-credits'}
    L.bodies.earth = {status: 'ready', credits: earthCredits}
    L._creditedBody = () => 'earth'
    L._showCredits()
    expect(getCredits().map((c) => c.id)).toEqual(['cesium'])
    expect(getCredits()[0].element).toBe(L.credits)
    expect(earthCredits.style.display).toBe('inline')
    L._creditedBody = () => null
    L._showCredits()
    expect(hasCredit('cesium')).toBe(false)
    expect(earthCredits.style.display).toBe('none')
  })

  it('puts Cesium\'s first, before celestiary\'s own', () => {
    const L = new CesiumLayers({})
    addCredit('other', {text: 'Someone'})
    L.credits = {id: 'cesium-credits'}
    L._creditedBody = () => 'earth'
    L._showCredits()
    expect(getCredits().map((c) => c.id)).toEqual(['cesium', 'other'])
  })

  it('credits New York\'s data only while the city is drawn', () => {
    const L = new CesiumLayers({})
    const drawn = () => {
      L._creditNewYork()
      return hasCredit('new-york')
    }
    L.active = [{name: 'earth', node: {}}]
    L._newYorkRange = 'show'
    // The switch off, or the city still building: nothing of it drawn.
    expect(drawn()).toBe(false)
    L._newYork = {status: 'loading', city: null}
    expect(drawn()).toBe(false)
    L._newYork = {status: 'ready', city: {}}
    expect(drawn()).toBe(true)
    expect(getCredits()[0].items).toEqual([
      {text: '© OpenStreetMap contributors (ODbL)', href: 'https://www.openstreetmap.org/copyright'},
      {text: 'NYC Open Data', href: 'https://opendata.cityofnewyork.us/'},
    ])
    // Out of the city's range ('keep': loaded, not drawn).
    L._newYorkRange = 'keep'
    expect(drawn()).toBe(false)
    L._newYorkRange = 'show'
    expect(drawn()).toBe(true)
    // Earth's layer warming or gone (celestiary's Earth shows), the homepage.
    L.active = []
    expect(drawn()).toBe(false)
    L.active = [{name: 'earth', node: {}}]
    expect(drawn()).toBe(true)
    // Freed (the switch off).
    L._newYork = null
    expect(drawn()).toBe(false)
  })

  it('times Cesium\'s credits down to the ion logo, keeps them whole while Bing\'s are in, and times New York\'s', () => {
    const L = new CesiumLayers({})
    let bing = false
    L.credits = {id: 'cesium-credits', querySelector: (sel) => (bing && sel === BING_LOGO_SELECTOR ? {} : null)}
    L._creditedBody = () => 'earth'
    L._showCredits()
    L.active = [{name: 'earth', node: {}}]
    L._newYorkRange = 'show'
    L._newYork = {status: 'ready', city: {}}
    L._creditNewYork()
    expect(getCredits().map((c) => [c.id, c.persistence, c.keepsLogo])).toEqual([
      ['cesium', 'timed', true], ['new-york', 'timed', false]])
    // Bing's logo in Cesium's credits: whole, the whole time.
    bing = true
    L._showCredits()
    expect(getCredits()[0]).toMatchObject({id: 'cesium', persistence: 'while-shown'})
    expect(bingShown(L.credits)).toBe(true)
    bing = false
    L._showCredits()
    expect(getCredits()[0]).toMatchObject({id: 'cesium', persistence: 'timed', keepsLogo: true})
    expect(bingShown(null)).toBe(false)
  })

  it('credits NASA GIBS while Earth\'s layer draws its night lights, VIIRS Black Marble from GIBS', () => {
    let exposure = 1
    const L = new CesiumLayers({renderer: {get toneMappingExposure() {
      return exposure
    }}})
    const earth = {night: {}, nightInView: true}
    L.bodies.earth = earth
    const lit = () => {
      L._creditNightLights()
      return hasCredit('nasa-gibs')
    }
    // Earth's layer warming: celestiary's Earth, whose lights are bundled.
    L.active = []
    expect(lit()).toBe(false)
    L.active = [{name: 'earth', node: {}}]
    expect(lit()).toBe(true)
    expect(getCredits()[0].persistence).toBe('timed')
    // All day side.
    earth.nightInView = false
    expect(lit()).toBe(false)
    earth.nightInView = true
    expect(lit()).toBe(true)
    // An exposure under which the lights are under a display step.
    exposure = 1e-12
    expect(lit()).toBe(false)
    exposure = 1
    // No night layer (a guest page that has none).
    earth.night = false
    expect(lit()).toBe(false)
  })

  it('credits the city drawn on Earth\'s guest page too', () => {
    const L = new CesiumLayers({})
    L.active = [{name: 'earth', node: {}}]
    L._newYorkRange = 'show'
    L._newYork = {status: 'ready', remote: true, step: null}
    L._creditNewYork()
    expect(hasCredit('new-york')).toBe(true)
  })
})


describe('a tileset\'s shader', () => {
  // Cesium, as far as sunlitShader uses it.
  const Cesium = {
    UniformType: {FLOAT: 'float', VEC3: 'vec3', SAMPLER_2D: 'sampler2D'},
    Cartesian3: class {
      constructor(x, y, z) {
        Object.assign(this, {x, y, z})
      }
    },
    LightingModel: {UNLIT: 'unlit'},
    CustomShader: class {
      constructor(options) {
        Object.assign(this, options)
      }
    },
  }

  it('lights a picture\'s imagery decoded by sRGB\'s curve, and the Moon\'s linear map as stored', () => {
    // Cesium's own decode (a 2.2 power) undone first, back to the stored value.
    const mars = sunlitShader(Cesium, 0.02, {srgb: true}).fragmentShaderText
    expect(mars).toContain('albedoOf(czm_linearToSrgb(material.diffuse)) * light')
    expect(mars).toContain('mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c))')
    const moon = sunlitShader(Cesium, 0, {lunar: true, srgb: false}).fragmentShaderText
    expect(moon).toContain('albedoOf(czm_linearToSrgb(material.diffuse)) * light')
    expect(moon).toContain('return c;')
    expect(moon).not.toContain('step(0.04045, c)')
  })
})


describe('the ground\'s light in the decode (CESIUM.md, "The ground\'s light")', () => {
  // The decode's arithmetic, mirrored: the frame is albedo × (floor +
  // (1 − floor) × Lambert); the albedo by the sphere's Lambert, mu.
  const decode = (lit, floor, keep, mu, T, E) => {
    const lam = floor + ((1 - floor) * Math.max(mu, 0))
    const albedo = lit / Math.max(lam, floor > 0 ? floor : 0.005)
    const sunLit = Math.max(lit - (albedo * floor), 0) / (1 - (floor * (1 - keep)))
    return (albedo * floor * keep) + (sunLit * T) + (albedo * E)
  }
  const a = 0.3
  const f = CESIUM_BODIES.earth.albedoFloor

  it('lights Earth\'s albedo by the Sun through the air and the sky, its floor gone', () => {
    expect(f).toBeGreaterThan(0)
    for (const mu of [0.02, 0.3, 0.9]) {
      expect(decode(a * (f + ((1 - f) * mu)), f, 0, mu, 0.6, 0.1)).toBeCloseTo(a * ((mu * 0.6) + 0.1), 12)
    }
    // The night side: the sky's light alone, from the floor's albedo.
    expect(decode(a * f, f, 0, -0.02, 0, 0.004)).toBeCloseTo(a * 0.004, 12)
  })

  it('keeps a tileset\'s night floor (Mars\'s), and is the frame again with no air', () => {
    const m = CESIUM_BODIES.mars.nightFloor
    const frame = a * (m + ((1 - m) * 0.5))
    expect(decode(frame, m, 1, 0.5, 1, 0)).toBeCloseTo(frame, 12)
    expect(decode(frame, m, 1, 0.5, 0.7, 0.05)).toBeCloseTo(a * (m + ((1 - m) * 0.5 * 0.7) + 0.05), 12)
  })

  it('is the shader\'s', () => {
    const source = readFileSync('./js/scene/cesium/CesiumLayers.js', 'utf8')
    expect(source).toContain('vec3 sunLit = max(lit - albedo * uNightFloor, 0.0) / (1.0 - uNightFloor * (1.0 - uKeepFloor));')
    expect(source).toContain('lit = albedo * uNightFloor * uKeepFloor + sunLit * groundSunT(0.0, mu) + albedo * groundSky(0.0, mu);')
  })
})


describe('when a body\'s layer comes on (tilesDrawable; #314)', () => {
  const tile = {}
  const globe = ({loaded = false, high = 0, medium = 0, drawn = 100} = {}) => ({frames: 3, widget: {scene: {globe: {
    tilesLoaded: loaded,
    _surface: {_tilesToRender: new Array(drawn).fill(tile), _tileLoadQueueHigh: new Array(high).fill(tile),
      _tileLoadQueueMedium: new Array(medium).fill(tile)},
  }}}})

  it('once nothing in view is a hole and most of what\'s drawn is at its level, before every tile is in', () => {
    expect(tilesDrawable(globe({medium: SHOW_REFINING_SHARE * 100}))).toBe(true)
    expect(tilesDrawable(globe({loaded: true, medium: 90}))).toBe(true)
  })

  it('not with a hole, with most still refining, before a frame, or with nothing drawn', () => {
    expect(tilesDrawable(globe({high: 1}))).toBe(false)
    expect(tilesDrawable(globe({medium: 26}))).toBe(false)
    // ?cesiumShow=noholes: only the holes count.
    expect(tilesDrawable(globe({medium: 90}), Infinity)).toBe(true)
    expect(tilesDrawable(globe({high: 1, medium: 90}), Infinity)).toBe(false)
    expect(tilesDrawable({...globe(), frames: 0})).toBe(false)
    expect(tilesDrawable(globe({drawn: 0}))).toBe(false)
  })

  it('as tilesReady for a body with no globe (a tileset)', () => {
    expect(tilesDrawable({frames: 3, widget: {scene: {}}, tileset: {tilesLoaded: false}})).toBe(false)
    expect(tilesDrawable({frames: 3, widget: {scene: {}}, tileset: {tilesLoaded: true}})).toBe(true)
  })

  it('from a guest page\'s status: once no holes; ?cesiumShow=refined or loaded, or an older guest, later', () => {
    const L = withGuests(new CesiumLayers({}))
    const body = {trips: [], iframe: {}}
    const status = (fields) => L.guests._onMessage('earth', body, {type: 'cesium:status', tilesLoaded: false, guest: 7, ...fields})
    status({noHoles: true, drawable: false})
    expect(body.drawable).toBe(true)
    status({guest: 6})
    expect(body.drawable).toBe(false)
    L.guests.show = 'refined'
    status({noHoles: true, drawable: false})
    expect(body.drawable).toBe(false)
    status({noHoles: true, drawable: true})
    expect(body.drawable).toBe(true)
    L.guests.show = 'loaded'
    status({noHoles: true, drawable: true})
    expect(body.drawable).toBe(false)
    status({tilesLoaded: true})
    expect(body.drawable).toBe(true)
  })
})
