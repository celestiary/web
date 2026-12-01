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
 * Made again when the map's version moves on (a new day): the new layer is
 * added once its picture is in, then the old one goes, so there's no frame
 * without ice.  Its alpha is the map's fade, 0 with the sea ice off.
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
  body.seaIce ??= {layer: null, url: null, version: 0, building: false, builtAt: -Infinity, retired: []}
  const state = body.seaIce
  releaseRetired(state, widget, now)
  // While the clock steps the frame moves on many times a second: a layer
  // at most every REBUILD_MS, which a timelapse doesn't miss.
  if (map.version > state.version && !state.building && now - state.builtAt >= REBUILD_MS) {
    state.building = true
    state.builtAt = now
    const version = map.version
    buildLayer(Cesium, map, rgb).then(({layer, url}) => {
      if (widget.isDestroyed?.()) {
        URL.revokeObjectURL(url)
        return
      }
      const layers = widget.imageryLayers
      const night = body.night && layers.contains(body.night) ? body.night : null
      layer.alpha = state.layer?.alpha ?? 0
      layers.add(layer, night ? layers.indexOf(night) : undefined)
      if (state.layer) {
        // Removed, not destroyed at once: a globe tile still in the load
        // queue can hold the old layer, and Cesium throws on a destroyed one
        // (as season.js removeLater, which says why; not imported: this is
        // the sea ice's chunk).  Destroyed once the tiles have settled.
        layers.remove(state.layer, false)
        state.retired.push({layer: state.layer, url: state.url, at: performance.now()})
      }
      Object.assign(state, {layer, url, version})
    }).catch((err) => {
      console.warn('[cesium layer] sea ice layer failed; none on Cesium\'s Earth', err)
      state.version = version
    }).finally(() => {
      state.building = false
    })
  }
  if (state.layer) {
    state.layer.alpha = on ? map.gain() : 0
  }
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
