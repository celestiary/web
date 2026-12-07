// `tiles=free`: Earth for Bldrs Share's anonymous, default-on layer, from
// sources free for commercial production use with no key and no per-user
// cost (design/CesiumGuest.md, "Other hosts: Bldrs Share"; CESIUM.md,
// "Data"):
//
// - imagery: the months' Blue Marble the guest draws without ion (bundled
//   with celestiary, fetched from `data=`; public domain), and over it,
//   inside the United States only, USGS The National Map's orthoimagery
//   (public domain), in boxes round US territory so nothing is asked for
//   elsewhere (US_REGIONS);
// - terrain: Mapterhorn's Terrarium tiles (Copernicus GLO-30 everywhere,
//   national lidar where there is some), decoded here into Cesium heightmaps
//   (mapterhornTerrain);
// - credits as Cesium credits on screen, each a link, so they reach the host
//   in `cesium:status` as `{text, href}` (credits.js creditsOf).
//
// Never OpenStreetMap's tile servers: their policy forbids an app's
// default-on traffic (that is `tiles=open`, for light use).  Only the guest
// page imports this, and only Bldrs hosts get it (tiles.js guestTiles).


/** USGS The National Map's orthoimagery: Web Mercator, 256 px JPEG, y before x. */
export const USGS_IMAGERY_URL =
  'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'
/**
 * The USGS layer's first level (~600 m a pixel; the Blue Marble's are ~5 km)
 * and its last (~0.3 m).  Globe tiles from USGS_GLOBE_LEVEL on take it, so a
 * globe tile from afar never asks for a mosaic of level 8 tiles.
 */
export const USGS_MIN_LEVEL = 8
export const USGS_MAX_LEVEL = 19
export const USGS_GLOBE_LEVEL = 7

/**
 * The service answers outside its data, in Canada and Mexico along the
 * borders, with white tiles: drawn transparent (an ImageryLayer's
 * colorToAlpha), with this threshold for JPEG's near-whites.
 */
export const USGS_WHITE_THRESHOLD = 0.02

/**
 * US territory as boxes, [west, south, east, north] degrees, a staircase
 * inside the borders where it's cheap and over them where it isn't (the
 * Great Lakes, the Rio Grande): the USGS layer asks only inside these, and
 * clears the white the service answers in Canada and Mexico within them.
 * The contiguous states, Alaska (and the Aleutians west of 180°), Hawaii's
 * main islands, Puerto Rico and the US Virgin Islands.
 */
export const US_REGIONS = [
  // The contiguous states.
  [-124.8, 32.5, -114.6, 49.0], // The Pacific states, Nevada, Idaho
  [-114.6, 31.3, -103.0, 49.0], // The mountain states, Arizona, New Mexico
  [-103.0, 28.9, -94.0, 49.0], // The plains, Texas but its south and west
  [-106.7, 29.0, -103.0, 31.3], // Far west Texas
  [-100.7, 27.5, -96.8, 28.9], // South Texas
  [-99.6, 25.8, -96.8, 27.5], // The Rio Grande valley
  [-94.0, 28.8, -82.5, 46.0], // The South and the Midwest
  [-94.0, 46.0, -84.4, 49.4], // The upper Midwest, Lake Superior
  [-82.5, 24.4, -79.9, 31.0], // Florida's peninsula
  [-82.5, 31.0, -75.2, 42.0], // The Southeast to Pennsylvania
  [-75.2, 38.8, -69.9, 42.0], // New Jersey to Cape Cod
  [-79.8, 42.0, -66.9, 43.3], // Western New York to Maine's coast
  [-76.5, 43.3, -66.9, 45.0], // Northern New York, New England
  [-71.1, 45.0, -66.9, 47.5], // Northern Maine
  // Alaska.
  [-180.0, 51.2, -141.0, 71.5],
  [172.4, 51.2, 180.0, 53.1], // The Aleutians west of 180°
  [-141.0, 54.6, -129.9, 60.4], // The panhandle
  // Hawaii, Puerto Rico and the US Virgin Islands.
  [-160.3, 18.9, -154.7, 22.3],
  [-67.95, 17.6, -64.5, 18.6],
]


/** Mapterhorn's terrain: Terrarium-encoded, 512 px lossless WebP, XYZ Web Mercator. */
export const MAPTERHORN_URL = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'
/** Its tiles' size, in pixels. */
export const TERRARIUM_TILE = 512
/** Global to zoom 12 (Copernicus GLO-30), to 17 where national lidar is. */
export const MAPTERHORN_GLOBAL_ZOOM = 12
export const MAPTERHORN_MAX_ZOOM = 17
/**
 * The heightmap's samples a side: a quarter of the source's pixels a side,
 * at the zoom whose tile spans four of the globe's (terrariumZoom).
 */
export const HEIGHTMAP_SIZE = 129

/** The latitude past which Web Mercator has no tiles. */
const MERCATOR_MAX_LAT = 85.05112878


/** The credits, as a host receives them (`cesium:status` `credits`). */
export const FREE_CREDITS = {
  blueMarble: {
    text: 'Blue Marble Next Generation: NASA Earth Observatory',
    href: 'https://visibleearth.nasa.gov/collection/1484/blue-marble',
  },
  usgs: {
    text: 'USDA, USGS The National Map: Orthoimagery',
    href: 'https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map',
  },
  mapterhorn: {
    text: '© Mapterhorn; Copernicus DEM GLO-30 and national sources',
    href: 'https://mapterhorn.com/attribution',
  },
}


/**
 * A credit as a link, the HTML Cesium's Credit takes.
 *
 * @param {{text: string, href: string}} credit
 * @returns {string}
 */
export function creditHtml({text, href}) {
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`
}


/**
 * @param {object} Cesium
 * @param {{text: string, href: string}} credit
 * @returns {object} Cesium.Credit, on screen, so the guest's credits carry it
 */
function onScreenCredit(Cesium, credit) {
  return new Cesium.Credit(creditHtml(credit), true)
}


/**
 * Whether a place is in US_REGIONS.
 *
 * @param {number} lon Degrees
 * @param {number} lat Degrees
 * @returns {boolean}
 */
export function inUnitedStates(lon, lat) {
  return US_REGIONS.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n)
}


/**
 * Metres above mean sea level from a Terrarium pixel.
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number}
 */
export function decodeTerrarium(r, g, b) {
  return (r * 256) + g + (b / 256) - 32768
}


/**
 * A Terrarium tile's RGBA pixels (ImageData's) as heights, row by row.
 *
 * @param {Uint8ClampedArray|Uint8Array} rgba
 * @returns {Float32Array}
 */
export function decodeTerrariumTile(rgba) {
  const heights = new Float32Array(rgba.length / 4)
  for (let i = 0; i < heights.length; i++) {
    heights[i] = decodeTerrarium(rgba[4 * i], rgba[(4 * i) + 1], rgba[(4 * i) + 2])
  }
  return heights
}


/**
 * The Terrarium zoom for a globe tile: the one whose 512 px tiles have a
 * pixel every quarter of the heightmap's spacing at the tile's latitude
 * (a level L geographic tile is as wide as a level L + 1 Mercator one, and
 * the heightmap has 128 intervals to its 512 pixels, so L - 1 at the
 * equator, a level less for each doubling of Mercator's stretch).
 *
 * @param {number} level The globe tile's (geographic tiling)
 * @param {number} latDeg Its middle's latitude
 * @returns {number} Unclamped above: past MAPTERHORN_MAX_ZOOM there is no tile
 */
export function terrariumZoom(level, latDeg) {
  const stretch = 1 / Math.cos(Math.min(Math.abs(latDeg), MERCATOR_MAX_LAT) * Math.PI / 180)
  return Math.max(0, level - 1 - Math.round(Math.log2(stretch)))
}


/**
 * Global Web Mercator pixel coordinates at a zoom of 512 px tiles.
 *
 * @param {number} lon Degrees
 * @param {number} lat Degrees, clamped to Mercator's range
 * @param {number} zoom
 * @returns {{x: number, y: number}}
 */
export function mercatorPixel(lon, lat, zoom) {
  const n = TERRARIUM_TILE * (2 ** zoom)
  const phi = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat)) * Math.PI / 180
  return {
    x: (lon + 180) / 360 * n,
    y: (1 - (Math.log(Math.tan(phi) + (1 / Math.cos(phi))) / Math.PI)) / 2 * n,
  }
}


/**
 * The heightmap's sample positions over a tile: `size` × `size`, edge to
 * edge, row 0 at the north (HeightmapTerrainData's order).
 *
 * @param {{west: number, south: number, east: number, north: number}} rect Degrees
 * @param {number} size
 * @param {function(number, number, number, number): void} fn (lon, lat, column, row)
 */
function eachSample(rect, size, fn) {
  for (let row = 0; row < size; row++) {
    const lat = rect.north - ((rect.north - rect.south) * row / (size - 1))
    for (let col = 0; col < size; col++) {
      fn(rect.west + ((rect.east - rect.west) * col / (size - 1)), lat, col, row)
    }
  }
}


/**
 * The bilinear footprint of a global pixel position: the pixels round it,
 * between pixel centres, clamped to the world's.
 *
 * @param {number} px
 * @param {number} py
 * @param {number} zoom
 * @returns {{i0: number, i1: number, j0: number, j1: number, tx: number, ty: number}}
 */
function footprint(px, py, zoom) {
  const last = (TERRARIUM_TILE * (2 ** zoom)) - 1
  const fx = Math.max(0, Math.min(last, px - 0.5))
  const fy = Math.max(0, Math.min(last, py - 0.5))
  const i0 = Math.floor(fx)
  const j0 = Math.floor(fy)
  return {i0, j0, i1: Math.min(last, i0 + 1), j1: Math.min(last, j0 + 1), tx: fx - i0, ty: fy - j0}
}


/**
 * The Terrarium tiles a heightmap over `rect` reads at `zoom`.
 *
 * @param {object} rect Degrees
 * @param {number} zoom
 * @param {number} [size]
 * @returns {Array<{x: number, y: number}>}
 */
export function terrariumTilesFor(rect, zoom, size = HEIGHTMAP_SIZE) {
  const keys = new Map()
  eachSample(rect, size, (lon, lat) => {
    const p = mercatorPixel(lon, lat, zoom)
    const {i0, i1, j0, j1} = footprint(p.x, p.y, zoom)
    for (const i of [i0, i1]) {
      for (const j of [j0, j1]) {
        const x = Math.floor(i / TERRARIUM_TILE)
        const y = Math.floor(j / TERRARIUM_TILE)
        keys.set(`${x}/${y}`, {x, y})
      }
    }
  })
  return [...keys.values()]
}


/**
 * A heightmap over `rect`, bilinear between the Terrarium pixels' centres.
 *
 * @param {object} rect Degrees
 * @param {number} zoom
 * @param {function(number, number): Float32Array} tileAt (x, y): a tile's heights
 * @param {number} [size]
 * @returns {Float32Array} size × size, row 0 at the north
 */
export function sampleHeights(rect, zoom, tileAt, size = HEIGHTMAP_SIZE) {
  const out = new Float32Array(size * size)
  const at = (i, j) => {
    const tile = tileAt(Math.floor(i / TERRARIUM_TILE), Math.floor(j / TERRARIUM_TILE))
    return tile[((j % TERRARIUM_TILE) * TERRARIUM_TILE) + (i % TERRARIUM_TILE)]
  }
  eachSample(rect, size, (lon, lat, col, row) => {
    const p = mercatorPixel(lon, lat, zoom)
    const {i0, i1, j0, j1, tx, ty} = footprint(p.x, p.y, zoom)
    const top = (at(i0, j0) * (1 - tx)) + (at(i1, j0) * tx)
    const bottom = (at(i0, j1) * (1 - tx)) + (at(i1, j1) * tx)
    out[(row * size) + col] = (top * (1 - ty)) + (bottom * ty)
  })
  return out
}


/**
 * Whether a Terrarium tile is known to be missing: past the zoom the source
 * has anywhere, or under a tile past its global zoom that answered 404
 * (outside its lidar).  Below the global zoom a 404 is the sea (sea level).
 *
 * @param {Set<string>} missing `${z}/${x}/${y}` of the tiles past the global zoom that 404'd
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function knownMissing(missing, z, x, y) {
  if (z > MAPTERHORN_MAX_ZOOM) {
    return true
  }
  for (let zz = z; zz > MAPTERHORN_GLOBAL_ZOOM; zz--) {
    const shift = z - zz
    if (missing.has(`${zz}/${x >> shift}/${y >> shift}`)) {
      return true
    }
  }
  return false
}


/** Decoded tiles kept, most recently used last (each 1 MB of heights). */
const TILE_CACHE = 24


/**
 * Mapterhorn's terrain as a Cesium terrain provider: heightmaps on the
 * globe's own geographic tiling (as the ellipsoid's and ion's, so the poles
 * past Mercator's 85° are covered, from its last row), each sampled from the
 * Terrarium tiles under it.  A tile the source doesn't have (past zoom 17, or
 * past 12 outside lidar) is unavailable, and Cesium upsamples its parent;
 * at or under zoom 12 a 404 is open sea, at 0 m.  No vertex normals: the
 * globe is lit on the ellipsoid's normal, the slopes' shading only the
 * imagery's own (CESIUM.md, "Earth's lighting needs the terrain").
 *
 * @param {object} Cesium
 * @param {object} [opts]
 * @param {function(string): Promise<?Float32Array>} [opts.fetchTile] A
 *   tile's heights by URL, null for a 404 (tests); default fetches and decodes
 * @returns {object} Cesium.CustomHeightmapTerrainProvider
 */
export function mapterhornTerrain(Cesium, {fetchTile = fetchTerrariumTile} = {}) {
  const tilingScheme = new Cesium.GeographicTilingScheme()
  const missing = new Set()
  const cache = new Map()
  const tileUrl = (z, x, y) => MAPTERHORN_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y)
  const sea = new Float32Array(TERRARIUM_TILE * TERRARIUM_TILE)
  const tileHeights = (z, x, y) => {
    const key = `${z}/${x}/${y}`
    let entry = cache.get(key)
    if (entry) {
      cache.delete(key)
    } else {
      entry = fetchTile(tileUrl(z, x, y)).then((heights) => {
        if (heights) {
          return heights
        }
        if (z <= MAPTERHORN_GLOBAL_ZOOM) {
          return sea
        }
        missing.add(key)
        throw new Error(`no terrain at ${key}`)
      })
      // A failure isn't kept: a network error is tried again with the tile.
      entry.catch(() => cache.delete(key))
    }
    cache.set(key, entry)
    while (cache.size > TILE_CACHE) {
      cache.delete(cache.keys().next().value)
    }
    return entry
  }
  const planOf = (x, y, level) => {
    const r = tilingScheme.tileXYToRectangle(x, y, level)
    const deg = Cesium.Math.toDegrees
    const rect = {west: deg(r.west), south: deg(r.south), east: deg(r.east), north: deg(r.north)}
    const zoom = terrariumZoom(level, (rect.north + rect.south) / 2)
    return {rect, zoom, tiles: terrariumTilesFor(rect, zoom)}
  }
  const provider = new Cesium.CustomHeightmapTerrainProvider({
    width: HEIGHTMAP_SIZE,
    height: HEIGHTMAP_SIZE,
    tilingScheme,
    credit: onScreenCredit(Cesium, FREE_CREDITS.mapterhorn),
    callback: async (x, y, level) => {
      const {rect, zoom, tiles} = planOf(x, y, level)
      try {
        const loaded = new Map()
        await Promise.all(tiles.map(async (t) => {
          loaded.set(`${t.x}/${t.y}`, await tileHeights(zoom, t.x, t.y))
        }))
        return sampleHeights(rect, zoom, (tx, ty) => loaded.get(`${tx}/${ty}`))
      } catch (err) {
        // The globe's first levels have no parent to upsample: the ellipsoid.
        if (level < 2) {
          return new Float32Array(HEIGHTMAP_SIZE * HEIGHTMAP_SIZE)
        }
        throw err
      }
    },
  })
  // Unavailable tiles are upsampled from their parent at once, unasked.
  provider.getTileDataAvailable = (x, y, level) => {
    const {zoom, tiles} = planOf(x, y, level)
    return tiles.some((t) => knownMissing(missing, zoom, t.x, t.y)) ? false : undefined
  }
  // A failed tile is upsampled from its parent; nothing to log or retry.
  provider.errorEvent.addEventListener(() => undefined)
  return provider
}


/** One canvas for decoding, reused: each decode reads it back at once. */
let decodeCanvas = null


/**
 * Fetch a Terrarium tile and decode it into heights, its pixels read
 * exactly (no colour conversion, no premultiplied alpha).
 *
 * @param {string} url
 * @returns {Promise<?Float32Array>} null for a 404
 */
async function fetchTerrariumTile(url) {
  const response = await fetch(url)
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`terrain tile: HTTP ${response.status}`)
  }
  const bitmap = await createImageBitmap(await response.blob(),
      {premultiplyAlpha: 'none', colorSpaceConversion: 'none'})
  decodeCanvas ??= new OffscreenCanvas(TERRARIUM_TILE, TERRARIUM_TILE)
  const ctx = decodeCanvas.getContext('2d', {willReadFrequently: true})
  ctx.clearRect(0, 0, TERRARIUM_TILE, TERRARIUM_TILE)
  ctx.drawImage(bitmap, 0, 0, TERRARIUM_TILE, TERRARIUM_TILE)
  bitmap.close()
  return decodeTerrariumTile(ctx.getImageData(0, 0, TERRARIUM_TILE, TERRARIUM_TILE).data)
}


/**
 * USGS's orthoimagery, one layer a region of US_REGIONS (a layer's
 * `rectangle` is where it draws and asks), over the Blue Marble.  Its credit
 * goes with its tiles drawn (getTileCredits), so a host sees it only while
 * US imagery is in view.  Nothing below USGS_MIN_LEVEL is asked for, not
 * even as the parent of a tile that failed: the Blue Marble is there.
 *
 * @param {object} Cesium
 * @returns {Array<object>} Cesium.ImageryLayers
 */
export function usgsLayers(Cesium) {
  const provider = new Cesium.UrlTemplateImageryProvider({
    url: USGS_IMAGERY_URL,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    tileWidth: 256,
    tileHeight: 256,
    minimumLevel: USGS_MIN_LEVEL,
    maximumLevel: USGS_MAX_LEVEL,
  })
  const credits = [onScreenCredit(Cesium, FREE_CREDITS.usgs)]
  provider.getTileCredits = () => credits
  const request = provider.requestImage.bind(provider)
  provider.requestImage = (x, y, level, req) => (level < USGS_MIN_LEVEL ?
    Promise.reject(new Error('under the USGS layer\'s first level')) : request(x, y, level, req))
  // A 404 (open sea, outside the data) falls back to its parent; quietly.
  provider.errorEvent.addEventListener(() => undefined)
  return US_REGIONS.map(([w, s, e, n]) => new Cesium.ImageryLayer(provider, {
    rectangle: Cesium.Rectangle.fromDegrees(w, s, e, n),
    minimumTerrainLevel: USGS_GLOBE_LEVEL,
    colorToAlpha: Cesium.Color.WHITE,
    colorToAlphaThreshold: USGS_WHITE_THRESHOLD,
  }))
}


/**
 * Before the widget is made: Earth's Blue Marble credited on screen, as a
 * link, so the host gets it (the guest page only; celestiary's own stays as
 * it was).
 *
 * @param {object} Cesium
 * @param {object} earth CESIUM_BODIES.earth
 */
export function creditFreeBase(Cesium, earth) {
  earth.monthlyImagery = {...earth.monthlyImagery, credit: onScreenCredit(Cesium, FREE_CREDITS.blueMarble)}
}


/**
 * After the widget is made: USGS over the Blue Marble in the US, and
 * Mapterhorn's terrain.  Earth's globe only.
 *
 * @param {object} body From createWidget
 */
export function addFreeTiles(body) {
  const {Cesium, widget} = body
  for (const layer of usgsLayers(Cesium)) {
    widget.imageryLayers.add(layer)
  }
  widget.scene.globe.terrainProvider = mapterhornTerrain(Cesium)
}


/**
 * @param {string} s
 * @returns {string}
 */
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
