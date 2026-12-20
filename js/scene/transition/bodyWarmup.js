import {Vector3} from 'three'
import {LOAD_FRAC as PLACES_LOAD_FRAC} from '../Places.js'


/**
 * A travel's preparer for the bodies it arrives among (design/Transitions.md,
 * "Bodies"): each body's near surface built, its shaders compiled and its
 * maps uploaded, a step a frame, while the camera is still far, so the frame
 * that first draws it does none of it.  Before, all of it fell on that
 * frame: Earth's five maps (two 4096×2048 months of the Blue Marble, the
 * 3600×1800 night lights) and three programs at its first pixel, the Moon's
 * beside it a few pixels later.
 */


/**
 * A body under this many pixels in radius at the arrival is left alone: it
 * is a point there, and its surface isn't drawn.
 */
export const SUBJECT_MIN_PX = 1


/** Compiles a body gets: a second for what was built after the first */
export const COMPILE_ROUNDS = 2


/** Points along a travel where the bodies passed are looked for */
export const PATH_SAMPLES = 16


/**
 * The bodies a travel will draw as discs: the destination, the planet it
 * goes round (the Moon's Earth, flown past on the way), any other body in
 * the arrival's view at least SUBJECT_MIN_PX in radius, and, given where
 * the travel starts, any that size in view on the way (Earth's Moon,
 * passed on the flight in from the Sun: its first draw was a 400 ms frame
 * a few pixels out).  The way is taken as straight, looking at the
 * destination, and sampled more closely the nearer it is.
 *
 * @param {object} objects Scene.objects, by name
 * @param {object} body The destination
 * @param {Vector3} arrival Where the camera arrives, world
 * @param {number} halfFov Half the vertical field, radians
 * @param {number} heightPx The canvas's height
 * @param {number} [aspect] Width over height
 * @param {Vector3} [from] Where the travel starts, world
 * @returns {Array<object>} The destination first
 */
export function arrivalSubjects(objects, body, arrival, halfFov, heightPx, aspect = 1, from = null) {
  const subjects = [body]
  const parent = objects[body.props?.parent]
  if (parent?.props?.radius?.scalar > 0 && parent.props.type !== 'star' && parent.preloadNear) {
    subjects.push(parent)
  }
  const centre = body.getWorldPosition(new Vector3())
  const halfWide = Math.atan(Math.tan(halfFov) * Math.max(aspect, 1))
  const cone = Math.hypot(halfFov, halfWide)
  const eyes = [arrival]
  if (from) {
    // Halving the way left each sample: near the destination, where the
    // bodies beside it grow, the samples are close.
    for (let i = 0; i < PATH_SAMPLES; i++) {
      eyes.push(arrival.clone().lerp(from, 2 ** -i))
    }
  }
  const pos = new Vector3()
  const ahead = new Vector3()
  const toward = new Vector3()
  const seen = (r, eye) => {
    const dist = pos.distanceTo(eye)
    if (!(dist > r)) {
      return false
    }
    const angular = Math.asin(r / dist)
    if (angular / halfFov * heightPx / 2 < SUBJECT_MIN_PX) {
      return false
    }
    ahead.copy(centre).sub(eye)
    toward.copy(pos).sub(eye)
    return ahead.lengthSq() === 0 || toward.angleTo(ahead) <= cone + angular
  }
  for (const obj of Object.values(objects)) {
    const r = obj?.props?.radius?.scalar
    if (!(r > 0) || subjects.includes(obj) || obj.props.type === 'star' || !obj.preloadNear) {
      continue
    }
    obj.getWorldPosition(pos)
    if (eyes.some((eye) => seen(r, eye))) {
      subjects.push(obj)
    }
  }
  return subjects
}


/**
 * Every texture a material samples: its own slots, and the uniforms its
 * program was built with (an onBeforeCompile's: Earth's night lights,
 * months, sea ice), once it has one.
 *
 * @param {object} material
 * @param {object} properties The renderer's (renderer.properties)
 * @returns {Set<object>}
 */
export function materialTextures(material, properties) {
  const textures = new Set()
  const add = (v) => {
    if (v?.isTexture) {
      textures.add(v)
    } else if (Array.isArray(v)) {
      v.forEach(add)
    }
  }
  for (const v of Object.values(material)) {
    add(v)
  }
  for (const u of Object.values(material.uniforms ?? {})) {
    add(u?.value)
  }
  for (const u of Object.values(properties.get(material)?.uniforms ?? {})) {
    add(u?.value)
  }
  return textures
}


/**
 * @param {object} texture
 * @param {object} properties
 * @returns {boolean} Whether it has data to upload and isn't on the GPU at
 *   its version yet
 */
export function needsUpload(texture, properties) {
  if (texture.isRenderTargetTexture || texture.isVideoTexture) {
    return false
  }
  const image = texture.image
  const loaded = image && (image.data || image.width > 0 || image.complete === true ||
    (Array.isArray(image) && image.length > 0))
  return Boolean(loaded) && properties.get(texture).__version !== texture.version
}


// Each map's bitmap, made off the main thread (bitmapReady): {image, bitmap,
// done}, by texture.
const bitmaps = new WeakMap()


/**
 * Whether a map is ready for a quick upload (uploadMap).  An image
 * element's upload converted it on the main thread (flipped, unpremultiplied
 * and decoded, in the upload's call): on an M2, 80 to 127 ms for each of
 * Earth's 4096 × 2048 maps, 71 for the Moon's.  So an ImageBitmap of it is
 * made first, flipped as the texture wants, off the thread
 * (`createImageBitmap`), and the upload takes that.  Anything else, or
 * where there's no createImageBitmap, is ready as it is.
 *
 * @param {object} texture
 * @returns {boolean} False while its bitmap is being made
 */
export function bitmapReady(texture) {
  const image = texture.image
  if (typeof createImageBitmap !== 'function' || typeof HTMLImageElement === 'undefined' ||
    !(image instanceof HTMLImageElement)) {
    return true
  }
  let entry = bitmaps.get(texture)
  if (entry?.image !== image) {
    entry = {image, bitmap: null, done: false}
    bitmaps.set(texture, entry)
    // three uploads its sRGB and linear maps with no colour conversion
    // (their primaries are the working space's), so none here either.
    createImageBitmap(image, {
      imageOrientation: texture.flipY ? 'flipY' : 'from-image',
      premultiplyAlpha: texture.premultiplyAlpha ? 'premultiply' : 'none',
      colorSpaceConversion: 'none',
    }).then((bitmap) => {
      entry.bitmap = bitmap
      entry.done = true
    }, () => {
      entry.done = true
    })
    return false
  }
  return entry.done
}


/**
 * Upload a map, from its bitmap where bitmapReady made one: the texture
 * takes the bitmap (unflipped: it's flipped already) for the upload, then
 * its own image again, so whatever later updates it does as before.  The
 * GPU holds the same pixels either way; the bitmap is freed.
 *
 * @param {object} renderer
 * @param {object} texture
 */
export function uploadMap(renderer, texture) {
  const entry = bitmaps.get(texture)
  const bitmap = entry?.image === texture.image ? entry.bitmap : null
  bitmaps.delete(texture)
  if (!bitmap) {
    renderer.initTexture(texture)
    return
  }
  const {image, flipY} = texture
  texture.image = bitmap
  texture.flipY = false
  try {
    renderer.initTexture(texture)
  } finally {
    texture.image = image
    texture.flipY = flipY
    bitmap.close?.()
  }
}


/**
 * @param {object} node A body's node
 * @returns {Array<object>} The materials under it, once each
 */
function materialsUnder(node) {
  const materials = new Set()
  node.traverse((o) => {
    if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m) {
          materials.add(m)
        }
      }
    }
  })
  return [...materials]
}


/**
 * A travel's preparer: ThreeUi registers it with its scheduler.
 *
 * @param {object} ui ThreeUi: renderer, scene, camera, _sceneRT, height,
 *   width
 * @param {Function} objects Scene.objects, now
 * @param {Function} [placesOn] Whether the places' names are on (the `p`
 *   setting, shown yet or not)
 * @returns {Function} preparer(transition, plan)
 */
export function bodyPreparer(ui, objects, placesOn = () => true) {
  return (transition, {body, arrivalWorld, fromWorld = null}) => {
    const all = objects()
    if (!all || !body?.props?.radius) {
      return
    }
    const halfFov = ui.camera.fov * Math.PI / 360
    const subjects = arrivalSubjects(all, body, arrivalWorld, halfFov, ui.height, ui.width / ui.height, fromWorld)
    subjects.forEach((node, i) => addBodyTasks(transition, ui, node, i))
    // Its Cesium layer's passes (CesiumLayers.warmTargets).
    const layerPasses = ui.layers?.warmTargets?.(body.props.name) ?? []
    if (layerPasses.length > 0) {
      addWarmTasks(transition, ui, `cesium:${body.props.name}`, () => layerPasses, {priority: 0.4})
    }
    // The destination's places, fetched on the way where the arrival asks
    // for them (Places.LOAD_FRAC of the frame's height across) with their
    // names on.
    const places = body.places
    const dist = body.getWorldPosition(new Vector3()).distanceTo(arrivalWorld)
    const across = Math.asin(Math.min(body.props.radius.scalar / Math.max(dist, 1e-30), 1)) / halfFov
    if (places?.ensureLoaded && across >= PLACES_LOAD_FRAC && placesOn()) {
      transition.add({name: `places:${body.props.name}`, priority: 0, start: () => places.ensureLoaded()})
    }
  }
}


/**
 * A body's tasks: its near surface built (Planet.preloadNear: its maps'
 * fetches start), then its programs compiled and its maps uploaded
 * (addWarmTasks), once the surface is.
 *
 * @param {object} transition
 * @param {object} ui
 * @param {object} node
 * @param {number} order 0 for the destination
 */
export function addBodyTasks(transition, ui, node, order) {
  const name = node.props?.name ?? node.name
  transition.add({name: `near:${name}`, priority: order, start: () => node.preloadNear?.()})
  addWarmTasks(transition, ui, name, () => [node], {
    priority: order,
    ready: () => Boolean(node.surface),
    // Done once the surface's maps are all in, and up.
    loaded: () => node.surfaceReady?.() !== false,
  })
}


/**
 * A travel's preparer for the overlays the arrival shows (the names, the
 * orbits): their programs compiled and their maps uploaded on the way.  On
 * the homepage they're held hidden until a flight arrives, and their first
 * draw then uploaded the star names' sheet, 6086 px square, in one frame
 * (370 ms on SwiftShader, after Mars's arrival and the Moon's).  Once done,
 * a later travel's tasks find nothing to do.
 *
 * @param {object} ui
 * @param {Function} roots The overlays' nodes that will show, now
 * @returns {Function} preparer(transition, plan)
 */
export function overlayPreparer(ui, roots) {
  return (transition) => {
    addWarmTasks(transition, ui, 'overlays', () => (roots() ?? []).filter(Boolean), {priority: 100})
  }
}


/**
 * Compile and upload ahead, a GPU step a tick: the programs of every
 * material under the roots compiled for the scene buffer, all in a step
 * (COMPILE_ROUNDS tries each root), then their maps uploaded, one a step,
 * each from a bitmap made off the main thread (bitmapReady).
 *
 * @param {object} transition
 * @param {object} ui ThreeUi: renderer, scene, camera, _sceneRT
 * @param {string} name For the report
 * @param {Function} roots The nodes, now
 * @param {object} [opts]
 * @param {number} [opts.priority]
 * @param {Function} [opts.ready] Whether there's anything to compile yet
 * @param {Function} [opts.loaded] Whether every map has arrived: the upload
 *   waits for those still on their way
 */
export function addWarmTasks(transition, ui, name, roots, {priority = 0, ready = () => true, loaded = () => true} = {}) {
  const renderer = ui.renderer
  const properties = renderer.properties
  const tries = new Map()
  const uploaded = new WeakSet()
  let compiling = false
  let compiled = false
  // A root is a node drawn in the scene with its camera, or {node, scene,
  // camera} for one a pass draws in a scene of its own.
  const entries = () => roots().map((r) => (r.isObject3D ? {node: r} : r))
  const materials = () => {
    const all = new Set()
    for (const {node} of entries()) {
      materialsUnder(node).forEach((m) => all.add(m))
    }
    return all
  }
  transition.add({
    name: `compile:${name}`, gpu: true, priority,
    step: () => {
      if (compiling || !ready()) {
        return 'idle'
      }
      // The roots with a material not yet compiled, tried fewer than
      // COMPILE_ROUNDS times: a second try for what was built meanwhile (the
      // cloud shell); a material that two can't compile is left to its draw.
      const todo = entries().filter(({node}) => (tries.get(node) ?? 0) < COMPILE_ROUNDS &&
        materialsUnder(node).some((m) => !properties.get(m)?.currentProgram))
      if (todo.length === 0) {
        compiled = true
        return true
      }
      compiling = true
      const target = renderer.getRenderTarget()
      // The program's key has the render target's colour space and tone
      // mapping: compiled for the canvas, the scene buffer's draw would
      // build another.
      renderer.setRenderTarget(ui._sceneRT ?? null)
      const all = todo.map(({node, scene, camera}) => {
        tries.set(node, (tries.get(node) ?? 0) + 1)
        return renderer.compileAsync(node, camera ?? ui.camera, scene ?? ui.scene).catch((err) => {
          console.warn(`[transition] compiling ${name} failed`, err)
          tries.set(node, COMPILE_ROUNDS)
        })
      })
      renderer.setRenderTarget(target)
      Promise.all(all).finally(() => {
        compiling = false
      })
      return false
    },
  })
  transition.add({
    name: `upload:${name}`, gpu: true, priority: priority + 0.5,
    step: () => {
      // After the compile: its uniforms say which maps the shaders sample.
      if (!compiled) {
        return 'idle'
      }
      let waiting = false
      for (const material of materials()) {
        for (const texture of materialTextures(material, properties)) {
          // Once each: a map the page redraws (the clouds' tiles as they
          // land) is the page's to upload again.
          if (uploaded.has(texture) || !needsUpload(texture, properties)) {
            continue
          }
          if (!bitmapReady(texture)) {
            waiting = true
            continue
          }
          uploaded.add(texture)
          uploadMap(renderer, texture)
          return false
        }
      }
      return loaded() && !waiting ? true : 'idle'
    },
  })
}
