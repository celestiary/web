import {LinearFilter, RGBAFormat, Texture, UnsignedByteType, Vector3} from 'three'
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


// Each map's upload in the making (bitmapReady, uploadMap), by texture:
// {image, bitmap, done, strips, staging, next}.
const bitmaps = new WeakMap()


/**
 * A map over this many pixels goes up in strips (uploadMap): on an M2 a
 * 4096 × 2048 map took 47 to 93 ms in a call even from a bitmap.
 */
export const STRIP_PIXELS = 1 << 19


/** The strips a step uploads, after the first, while within this */
export const STRIP_BUDGET_MS = 3


/**
 * @param {object} texture
 * @param {object} image Its bitmap
 * @returns {boolean} Whether it goes up in strips: a plain 8-bit RGBA map
 *   over STRIP_PIXELS, with the GL to copy it
 */
function stripped(texture, image) {
  return image.width * image.height > STRIP_PIXELS && typeof texture.clone === 'function' &&
    texture.format === RGBAFormat && texture.type === UnsignedByteType &&
    !texture.internalFormat && texture.mipmaps.length === 0 && !texture.isDataTexture
}


/**
 * Whether a map is ready for a quick upload (uploadMap).  An image
 * element's upload converted it on the main thread (flipped, unpremultiplied
 * and decoded, in the upload's call): on an M2, 80 to 127 ms for each of
 * Earth's 4096 × 2048 maps, 71 for the Moon's.  So an ImageBitmap of it is
 * made first, flipped as the texture wants, off the thread
 * (`createImageBitmap`), and then, for a big map, the strips it goes up in
 * (stripped).  Anything else, or where there's no createImageBitmap, is
 * ready as it is.
 *
 * @param {object} texture
 * @returns {boolean} False while its bitmaps are being made
 */
export function bitmapReady(texture) {
  const image = texture.image
  if (typeof createImageBitmap !== 'function') {
    return true
  }
  if (isCanvas(image)) {
    // A big canvas (the names' sheet, 6086 px square) goes up in strips,
    // each snapshotted as it's wanted (uploadStrips).
    if (stripped(texture, image) && bitmaps.get(texture)?.image !== image) {
      dropUpload(texture)
      const rows = Math.max(1, Math.floor(STRIP_PIXELS / image.width))
      const strips = []
      for (let y = 0; y < image.height; y += rows) {
        const h = Math.min(rows, image.height - y)
        strips.push({source: y, y: texture.flipY ? image.height - y - h : y, h, bitmap: null, made: null})
      }
      bitmaps.set(texture, {image, bitmap: null, done: true, strips, size: [image.width, image.height],
        staging: null, next: 0, opts: bitmapOptions(texture)})
    }
    return true
  }
  if (typeof HTMLImageElement === 'undefined' || !(image instanceof HTMLImageElement)) {
    return true
  }
  let entry = bitmaps.get(texture)
  if (entry?.image !== image) {
    dropUpload(texture)
    entry = {image, bitmap: null, done: false, strips: null, staging: null, next: 0}
    bitmaps.set(texture, entry)
    decodeOffThread(image, bitmapOptions(texture)).then((bitmap) => {
      if (!stripped(texture, bitmap)) {
        entry.bitmap = bitmap
        entry.done = true
        return
      }
      // Its strips, in the GL's row order (the bitmap is flipped already).
      const rows = Math.max(1, Math.floor(STRIP_PIXELS / bitmap.width))
      const made = []
      for (let y = 0; y < bitmap.height; y += rows) {
        const h = Math.min(rows, bitmap.height - y)
        made.push(createImageBitmap(bitmap, 0, y, bitmap.width, h).then((b) => ({y, h, bitmap: b})))
      }
      return Promise.all(made).then((strips) => {
        entry.strips = strips
        entry.size = [bitmap.width, bitmap.height]
        entry.done = true
      }).finally(() => bitmap.close?.())
    }).catch(() => {
      entry.strips = null
      entry.done = true
    })
    return false
  }
  return entry.done
}


/**
 * @param {object} image
 * @returns {boolean} Whether it's a canvas
 */
function isCanvas(image) {
  return (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) ||
    (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas)
}


/**
 * three uploads its sRGB and linear maps with no colour conversion (their
 * primaries are the working space's), so none here either.
 *
 * @param {object} texture
 * @returns {object} createImageBitmap's options for its upload
 */
function bitmapOptions(texture) {
  return {
    imageOrientation: texture.flipY ? 'flipY' : 'from-image',
    premultiplyAlpha: texture.premultiplyAlpha ? 'premultiply' : 'none',
    colorSpaceConversion: 'none',
  }
}


/**
 * An image's bitmap, decoded off the main thread: from its bytes (fetched
 * again, from the HTTP cache), since a bitmap of the element itself is made
 * on the main thread, synchronously (Chrome: 47 to 73 ms for a 4096 × 2048
 * map on SwiftShader's machine, the 64 to 93 ms upload steps on an M2).
 * From the element where its bytes can't be had.
 *
 * @param {object} image An image element
 * @param {object} opts createImageBitmap's
 * @returns {Promise<object>} The ImageBitmap
 */
function decodeOffThread(image, opts) {
  const src = image.currentSrc || image.src
  if (typeof fetch !== 'function' || !src) {
    return createImageBitmap(image, opts)
  }
  const mode = image.crossOrigin === null || image.crossOrigin === undefined ? 'same-origin' : 'cors'
  return fetch(src, {mode, credentials: image.crossOrigin === 'use-credentials' ? 'include' : 'same-origin'})
      .then((response) => {
        if (!response.ok) {
          throw new Error(`${response.status}`)
        }
        return response.blob()
      })
      .then((blob) => createImageBitmap(blob, opts))
      .catch(() => createImageBitmap(image, opts))
}


/**
 * Forget a map's upload in the making, freeing its bitmaps and staging.
 *
 * @param {object} texture
 */
export function dropUpload(texture) {
  const entry = bitmaps.get(texture)
  if (!entry) {
    return
  }
  bitmaps.delete(texture)
  entry.bitmap?.close?.()
  entry.strips?.forEach((s) => s.bitmap?.close?.())
  entry.staging?.dispose()
}


/**
 * Upload a map, from the bitmap bitmapReady made: the texture takes the
 * bitmap (unflipped: it's flipped already) for the upload, then its own
 * image again, so whatever later updates it does as before.  A big map goes
 * up in strips over several calls, into a staging texture three doesn't
 * draw, then is copied on the GPU into its own at once (allocated then, its
 * mipmaps made from the copy), so no frame draws it half there.  The GPU
 * holds the same pixels either way; the bitmaps are freed.
 *
 * @param {object} renderer
 * @param {object} texture
 * @returns {boolean|string} Whether it's up; false: call again; 'wait': a
 *   strip is still being made, call again later
 */
export function uploadMap(renderer, texture) {
  const entry = bitmaps.get(texture)
  if (entry?.image === texture.image && entry.strips) {
    return uploadStrips(renderer, texture, entry)
  }
  const bitmap = entry?.image === texture.image ? entry.bitmap : null
  bitmaps.delete(texture)
  if (!bitmap) {
    renderer.initTexture(texture)
    return true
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
  return true
}


/**
 * @param {object} renderer
 * @param {object} texture
 * @param {object} entry Its upload (bitmaps)
 * @returns {boolean|string} Whether it's up, or 'wait' (uploadMap)
 */
function uploadStrips(renderer, texture, entry) {
  const gl = renderer.getContext()
  const state = renderer.state
  if (!entry.staging) {
    const [width, height] = entry.size
    const staging = new Texture()
    staging.image = {width, height}
    staging.colorSpace = texture.colorSpace
    staging.generateMipmaps = false
    staging.minFilter = staging.magFilter = LinearFilter
    staging.flipY = false
    staging.source.dataReady = false
    staging.needsUpdate = true
    renderer.initTexture(staging)
    entry.staging = staging
  }
  entry.version ??= texture.version
  const t0 = performance.now()
  while (entry.next < entry.strips.length) {
    if (entry.next > 0 && performance.now() - t0 > STRIP_BUDGET_MS) {
      return false
    }
    const strip = entry.strips[entry.next]
    if (!strip.bitmap) {
      // A canvas's strip, snapshotted when it's wanted, and the next's: a
      // step's work (the snapshot is a copy, here), or a wait.
      let started = false
      for (const s of entry.strips.slice(entry.next, entry.next + 2)) {
        started ||= !s.made
        s.made ??= createImageBitmap(entry.image, 0, s.source, entry.size[0], s.h, entry.opts)
            .then((b) => {
              if (bitmaps.get(texture) === entry) {
                s.bitmap = b
              } else {
                b.close?.()
              }
            }, () => {
              s.failed = true
            })
      }
      if (strip.failed) {
        dropUpload(texture)
        return true
      }
      return started ? false : 'wait'
    }
    entry.next++
    state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(entry.staging).__webglTexture)
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    state.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    state.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, strip.y, strip.bitmap.width, strip.h,
        gl.RGBA, gl.UNSIGNED_BYTE, strip.bitmap)
    strip.bitmap.close?.()
    strip.bitmap = null
    state.unbindTexture()
    if (entry.next < entry.strips.length) {
      // The copy waits for a step of its own.
      continue
    }
    return false
  }
  // Its own storage, then the copy (copyTextureToTexture makes the mipmaps).
  // If the page drew it meanwhile, three uploaded it then; if it changed
  // meanwhile (a canvas redrawn), three uploads it as it is now.
  if (renderer.properties.get(texture).__version !== texture.version && entry.version === texture.version) {
    const {mipmapsAutoUpdate} = texture
    texture.source.dataReady = false
    texture.mipmapsAutoUpdate = false
    try {
      renderer.initTexture(texture)
    } finally {
      texture.source.dataReady = true
      texture.mipmapsAutoUpdate = mipmapsAutoUpdate
    }
    renderer.copyTextureToTexture(entry.staging, texture)
  }
  dropUpload(texture)
  return true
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
  let inProgress = null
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
      // A big map's strips, one step after another.
      if (inProgress) {
        const up = uploadMap(renderer, inProgress)
        if (up === 'wait') {
          return 'idle'
        }
        if (up) {
          inProgress = null
        }
        return false
      }
      let waiting = false
      for (const material of materials()) {
        for (const texture of materialTextures(material, properties)) {
          // Once each: a map the page redraws (the clouds' tiles as they
          // land) is the page's to upload again.
          if (uploaded.has(texture)) {
            continue
          }
          if (!needsUpload(texture, properties)) {
            dropUpload(texture)
            continue
          }
          if (!bitmapReady(texture)) {
            waiting = true
            continue
          }
          uploaded.add(texture)
          const up = uploadMap(renderer, texture)
          if (up !== true) {
            inProgress = texture
          }
          return up === 'wait' ? 'idle' : false
        }
      }
      return loaded() && !waiting ? true : 'idle'
    },
  })
}
