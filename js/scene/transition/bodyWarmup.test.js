import {describe, expect, it} from 'bun:test'
import {Mesh, MeshBasicMaterial, Object3D, ShaderMaterial, Texture, Vector3} from 'three'
import TransitionScheduler from './TransitionScheduler.js'
import {
  COMPILE_ROUNDS, addWarmTasks, arrivalSubjects, bitmapReady, materialTextures, needsUpload, uploadMap,
} from './bodyWarmup.js'


/** @returns {Object3D} A body at x, of radius r */
function body(name, x, r, {parent = 'sun', type = 'planet'} = {}) {
  const o = new Object3D()
  o.position.set(x, 0, 0)
  o.props = {name, parent, type, radius: {scalar: r}}
  o.preloadNear = () => {}
  o.updateMatrixWorld()
  return o
}


/** A renderer's properties: a map with three's get */
function properties() {
  const m = new WeakMap()
  return {get: (o) => {
    if (!m.has(o)) {
      m.set(o, {})
    }
    return m.get(o)
  }}
}


const HALF_FOV = 22.5 * Math.PI / 180


describe('arrivalSubjects', () => {
  it('takes the destination, its planet, and what the arrival sees as a disc', () => {
    const earth = body('earth', 1e8, 6.4e6)
    const moon = body('moon', 1e8 + 3.8e8, 1.7e6, {parent: 'earth'})
    const mars = body('mars', 2e11, 3.4e6)
    const sun = body('sun', 0, 7e8, {type: 'star', parent: null})
    const objects = {sun, earth, moon, mars}
    // Arriving 3e7 m short of Earth, looking along +x: Mars is a point far
    // behind it, the Sun behind the camera.
    const arrival = new Vector3(1e8 - 3e7, 0, 0)
    const fromEarth = arrivalSubjects(objects, earth, arrival, HALF_FOV, 500)
    expect(fromEarth.map((o) => o.props.name)).toEqual(['earth', 'moon'])
    // The Moon's arrival: Earth is its planet, first after it.
    const atMoon = new Vector3(1e8 + 3.8e8 - 1e7, 0, 0)
    expect(arrivalSubjects(objects, moon, atMoon, HALF_FOV, 500).map((o) => o.props.name)).toEqual(['moon', 'earth'])
  })

  it('leaves a body out of the view, and one under a pixel', () => {
    const earth = body('earth', 0, 6.4e6)
    const moon = body('moon', 0, 1.7e6, {parent: 'earth'})
    moon.position.set(0, 0, 3.8e8)
    moon.updateMatrixWorld()
    const far = body('far', 1e14, 1e6)
    const arrival = new Vector3(-3e7, 0, 0)
    const names = arrivalSubjects({earth, moon, far}, earth, arrival, HALF_FOV, 500).map((o) => o.props.name)
    expect(names).toEqual(['earth'])
  })

  it('takes a body seen on the way, given where the travel starts', () => {
    const earth = body('earth', 1.5e11, 6.4e6)
    // The Moon, off to the side of the arrival's view but in the way's.
    const moon = body('moon', 1.5e11, 1.7e6, {parent: 'earth'})
    moon.position.set(1.5e11 - 2e8, 2e8, 0)
    moon.updateMatrixWorld()
    const arrival = new Vector3(1.5e11 - 2e7, 0, 0)
    const from = new Vector3(0, 0, 0)
    const objects = {earth, moon}
    expect(arrivalSubjects(objects, earth, arrival, HALF_FOV, 500).map((o) => o.props.name)).toEqual(['earth'])
    expect(arrivalSubjects(objects, earth, arrival, HALF_FOV, 500, 1.6, from).map((o) => o.props.name))
        .toEqual(['earth', 'moon'])
  })
})


describe('materialTextures and needsUpload', () => {
  it('finds a material\'s maps, its uniforms\' and its program\'s', () => {
    const map = new Texture()
    const u = new Texture()
    const p = new Texture()
    const material = new ShaderMaterial({uniforms: {a: {value: u}, b: {value: 1}}})
    material.map = map
    const props = properties()
    props.get(material).uniforms = {c: {value: p}, d: {value: [u]}}
    expect([...materialTextures(material, props)].sort((x, y) => x.id - y.id)).toEqual([map, u, p])
  })

  it('uploads a map with data, once a version', () => {
    const props = properties()
    const empty = new Texture()
    expect(needsUpload(empty, props)).toBe(false)
    const t = new Texture({width: 4, height: 4})
    t.needsUpdate = true
    expect(needsUpload(t, props)).toBe(true)
    props.get(t).__version = t.version
    expect(needsUpload(t, props)).toBe(false)
  })
})


describe('addWarmTasks', () => {
  it('compiles for the scene buffer, then uploads one map a frame', async () => {
    const props = properties()
    const maps = [new Texture({width: 2, height: 2}), new Texture({width: 2, height: 2})]
    maps.forEach((t) => {
      t.needsUpdate = true
    })
    const root = new Object3D()
    for (const map of maps) {
      root.add(new Mesh(undefined, new MeshBasicMaterial({map})))
    }
    const log = []
    const sceneRT = {}
    let target = null
    const renderer = {
      properties: props,
      getRenderTarget: () => target,
      setRenderTarget: (t) => {
        target = t
      },
      compileAsync: (node) => {
        log.push(['compile', target === sceneRT])
        node.traverse((o) => {
          if (o.material) {
            props.get(o.material).currentProgram = {}
          }
        })
        return Promise.resolve()
      },
      initTexture: (t) => {
        log.push(['upload', maps.indexOf(t)])
        props.get(t).__version = t.version
      },
    }
    const ui = {renderer, _sceneRT: sceneRT, camera: {}, scene: {}}
    const s = new TransitionScheduler({now: () => 0})
    s.addPreparer((t) => addWarmTasks(t, ui, 'x', () => [root]))
    const t = s.begin('travel', {})
    s.tick()
    expect(log).toEqual([['compile', true]])
    expect(target).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 0))
    s.tick() // the compile's done: nothing left uncompiled
    s.tick()
    s.tick()
    s.tick()
    expect(log).toEqual([['compile', true], ['upload', 0], ['upload', 1]])
    expect(t.phaseDone('prepare')).toBe(true)
  })

  it('gives up on a root after COMPILE_ROUNDS tries', async () => {
    const props = properties()
    const root = new Mesh(undefined, new MeshBasicMaterial())
    let compiles = 0
    const renderer = {
      properties: props, getRenderTarget: () => null, setRenderTarget: () => {},
      compileAsync: () => {
        compiles++
        return Promise.resolve()
      },
      initTexture: () => {},
    }
    const s = new TransitionScheduler({now: () => 0})
    s.addPreparer((t) => addWarmTasks(t, {renderer, camera: {}, scene: {}}, 'x', () => [root]))
    const t = s.begin('travel', {})
    for (let i = 0; i < 6; i++) {
      s.tick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(compiles).toBe(COMPILE_ROUNDS)
    expect(t.phaseDone('prepare')).toBe(true)
  })

  it('uploads a map once, though the page redraws it', () => {
    const props = properties()
    const map = new Texture({width: 2, height: 2})
    map.needsUpdate = true
    const root = new Mesh(undefined, new MeshBasicMaterial({map}))
    props.get(root.material).currentProgram = {}
    let uploads = 0
    const renderer = {
      properties: props, getRenderTarget: () => null, setRenderTarget: () => {},
      compileAsync: () => Promise.resolve(),
      initTexture: () => {
        uploads++
        map.needsUpdate = true // redrawn: never at its version
      },
    }
    const s = new TransitionScheduler({now: () => 0})
    s.addPreparer((t) => addWarmTasks(t, {renderer, camera: {}, scene: {}}, 'x', () => [root]))
    const t = s.begin('travel', {})
    for (let i = 0; i < 5; i++) {
      s.tick()
    }
    expect(uploads).toBe(1)
    expect(t.phaseDone('prepare')).toBe(true)
  })
})


describe('bitmapReady and uploadMap', () => {
  it('uploads an image element from a flipped bitmap made off the thread, then puts the element back', async () => {
    const saved = {HTMLImageElement: globalThis.HTMLImageElement, createImageBitmap: globalThis.createImageBitmap}
    class FakeImage {
      width = 4
      height = 2
    }
    const made = []
    globalThis.HTMLImageElement = FakeImage
    globalThis.createImageBitmap = (image, opts) => {
      const bitmap = {width: image.width, height: image.height, opts, closed: false, close() {
        this.closed = true
      }}
      made.push(bitmap)
      return Promise.resolve(bitmap)
    }
    try {
      const image = new FakeImage()
      const texture = new Texture(image)
      texture.needsUpdate = true
      expect(bitmapReady(texture)).toBe(false)
      await Promise.resolve()
      await Promise.resolve()
      expect(bitmapReady(texture)).toBe(true)
      expect(made[0].opts.imageOrientation).toBe('flipY')
      const seen = []
      uploadMap({initTexture: (t) => seen.push([t.image, t.flipY])}, texture)
      expect(seen).toEqual([[made[0], false]])
      expect(texture.image).toBe(image)
      expect(texture.flipY).toBe(true)
      expect(made[0].closed).toBe(true)
      // Anything but an image element uploads as it is.
      const data = new Texture({width: 2, height: 2})
      expect(bitmapReady(data)).toBe(true)
    } finally {
      Object.assign(globalThis, saved)
    }
  })
})
