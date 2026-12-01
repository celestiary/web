/**
 * Earth's sea ice on Cesium's globe (design/Cryosphere.md, phase 1;
 * CESIUM.md, "Sea ice"): the map celestiary's own surface draws
 * (seaice/SeaIceMap.js) as one imagery layer over the months' Blue Marble
 * and its detail, under the night lights: the ice's colour, its
 * concentration in alpha.  Cesium decodes each imagery sample by sRGB's
 * curve before blending (our patch's `imagerySrgb`), so the layer mixes
 * over the ocean in linear light, as the surface's shader does.  It covers
 * land too, where the map is 0 (MUR25 has no data on land, SSMIS's land and
 * coast classes are 0), so it needs no ocean mask of its own; SSMIS's
 * coarser coast puts a fringe of ice on the shore that celestiary's
 * hydrosphere mask clips and this doesn't (Cryosphere.md).
 *
 * In the sea ice's own chunk (SeaIceMap.js re-exports it), so it imports
 * nothing of the first load's: the ice's colour is handed in.
 *
 * Made again when the map's version moves on (a new day, or the atlas's frame
 * while the clock steps): the new layer goes in under the shown one, and the
 * shown one stays over it until the globe's tiles have the new picture (a
 * layer just added draws nothing until its imagery is on the tiles, and a
 * new month's Blue Marble keeps them loading longer: swapped in the same
 * frame, the ice blinked off and the dark sea showed, about once a month of
 * Earth breathing's clock).  Its alpha is the map's fade, 0 with the sea ice
 * off.
 */


/**
 * @param {object} body Earth's Cesium body (createWidget's)
 * @param {object} map SeaIceMap
 * @param {boolean} on Whether the sea ice is shown (the 'W' setting)
 * @param {Array<number>} rgb The ice's colour, sRGB bytes (seaIceShader.js SEA_ICE_RGB)
 * @param {number} [now] performance.now()
 */
export function syncSeaIceLayer(body, map, on, rgb, now = performance.now()) {
  const {Cesium, widget} = body
  if (!widget?.imageryLayers || typeof document === 'undefined') {
    return
  }
  body.seaIce ??= {layer: null, url: null, version: 0, building: false, builtAt: -Infinity, retired: [], pending: null}
  const state = body.seaIce
  releaseRetired(state, widget, now)
  swapWhenLoaded(state, widget, now)
  // While the clock steps the frame moves on many times a second: a layer
  // at most every REBUILD_MS, which a timelapse doesn't miss, and none while
  // the last is still loading under the shown one.
  if (map.version > state.version && !state.building && !state.pending && now - state.builtAt >= REBUILD_MS) {
    state.building = true
    state.builtAt = now
    const version = map.version
    buildLayer(Cesium, map, rgb).then(({layer, url}) => {
      if (widget.isDestroyed?.()) {
        URL.revokeObjectURL(url)
        return
      }
      const layers = widget.imageryLayers
      layer.alpha = state.layer?.alpha ?? 0
      state.version = version
      if (state.layer && layers.contains(state.layer)) {
        // Under the shown layer, which stays until the tiles have this one
        // (swapWhenLoaded).
        layers.add(layer, layers.indexOf(state.layer))
        state.pending = {layer, url, at: performance.now(), frames: 0}
        return
      }
      const night = body.night && layers.contains(body.night) ? body.night : null
      layers.add(layer, night ? layers.indexOf(night) : undefined)
      Object.assign(state, {layer, url})
    }).catch((err) => {
      console.warn('[cesium layer] sea ice layer failed; none on Cesium\'s Earth', err)
      state.version = version
    }).finally(() => {
      state.building = false
    })
  }
  const alpha = on ? map.gain() : 0
  if (state.layer) {
    state.layer.alpha = alpha
  }
  if (state.pending) {
    state.pending.layer.alpha = alpha
  }
}


/**
 * The new layer under the shown one takes its place once the globe's tiles
 * have its imagery: after a few frames (so the tiles have taken it into
 * their queues; `tilesLoaded` can still read true the frame it's added) and
 * once the load queues are empty, or after SWAP_MAX_MS whatever the tiles.
 * The old layer is retired, not destroyed (releaseRetired).
 *
 * @param {object} state body.seaIce
 * @param {object} widget
 * @param {number} now
 */
function swapWhenLoaded(state, widget, now) {
  const p = state.pending
  if (!p) {
    return
  }
  p.frames++
  const loaded = p.frames >= SWAP_MIN_FRAMES && widget.scene.globe?.tilesLoaded === true
  if (!loaded && now - p.at < SWAP_MAX_MS) {
    return
  }
  // Removed, not destroyed at once: a globe tile still in the load queue can
  // hold the old layer, and Cesium throws on a destroyed one (as season.js
  // removeLater, which says why; not imported: this is the sea ice's chunk).
  widget.imageryLayers.remove(state.layer, false)
  state.retired.push({layer: state.layer, url: state.url, at: now})
  Object.assign(state, {layer: p.layer, url: p.url, pending: null})
}


/**
 * @param {object} Cesium
 * @param {object} map SeaIceMap
 * @param {Array<number>} rgb
 * @returns {Promise<{layer: object, url: string}>} A layer of the map's
 *   picture over the whole globe, and the picture's `blob:` URL
 */
async function buildLayer(Cesium, map, rgb) {
  // The day's map, or the atlas's frame while the clock steps (map.picture).
  const {data, width, height} = map.picture(rgb)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.putImageData(new ImageData(data, width, height), 0, 0)
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no PNG from the canvas'))), 'image/png')
  })
  const url = URL.createObjectURL(blob)
  // Credited by the footer while drawn (gibs.js), not Cesium's credit display.
  const provider = await Cesium.SingleTileImageryProvider.fromUrl(url)
  return {layer: new Cesium.ImageryLayer(provider, {alpha: 0}), url}
}


/**
 * Destroy the replaced layers once the globe's tiles have settled (no tile in
 * the load queue can hold them), or after RETIRED_MAX_MS.
 *
 * @param {object} state body.seaIce
 * @param {object} widget
 * @param {number} now
 */
function releaseRetired(state, widget, now) {
  if (state.retired.length === 0) {
    return
  }
  const settled = widget.scene.globe?.tilesLoaded === true
  state.retired = state.retired.filter(({layer, url, at}) => {
    if (!settled && now - at < RETIRED_MAX_MS) {
      return true
    }
    if (!layer.isDestroyed()) {
      layer.destroy()
    }
    URL.revokeObjectURL(url)
    return false
  })
}


// The fastest the layer is made again, ms.
const REBUILD_MS = 250
// The longest a replaced layer waits for the tiles to settle, ms.
const RETIRED_MAX_MS = 30000
// Frames a new layer is under the shown one before it can take its place, and
// the longest it waits for the tiles, ms.
const SWAP_MIN_FRAMES = 3
const SWAP_MAX_MS = 1500
