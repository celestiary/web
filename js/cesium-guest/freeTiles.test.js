import {describe, expect, it} from 'bun:test'
import {creditsOf} from './credits.js'
import {
  FREE_CREDITS, HEIGHTMAP_SIZE, MAPTERHORN_MAX_ZOOM, TERRARIUM_TILE, US_REGIONS, USGS_IMAGERY_URL,
  creditHtml, decodeTerrarium, decodeTerrariumTile, inUnitedStates, knownMissing, mercatorPixel, sampleHeights,
  terrariumTilesFor, terrariumZoom,
} from './freeTiles.js'


/**
 * A Terrarium pixel for a height.
 *
 * @param {number} h Metres
 * @returns {Array<number>} [r, g, b]
 */
function encode(h) {
  const v = h + 32768
  const r = Math.floor(v / 256)
  const g = Math.floor(v - (r * 256))
  return [r, g, Math.round((v - (r * 256) - g) * 256)]
}


describe('Terrarium heights (Mapterhorn)', () => {
  it('decodes R·256 + G + B/256 − 32768', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0)
    expect(decodeTerrarium(0, 0, 0)).toBe(-32768)
    // Mont Blanc's 4,808 m, and the Dead Sea's −430.5.
    expect(decodeTerrarium(146, 200, 0)).toBe(4808)
    expect(decodeTerrarium(...encode(-430.5))).toBe(-430.5)
    expect(decodeTerrarium(127, 255, 128)).toBe(-0.5)
  })

  it('decodes a tile\'s RGBA, row by row, ignoring alpha', () => {
    const rgba = new Uint8ClampedArray([...encode(100), 255, ...encode(8848), 0])
    expect([...decodeTerrariumTile(rgba)]).toEqual([100, 8848])
  })

  it('picks a zoom a level under the globe tile\'s, less where Mercator stretches', () => {
    expect(terrariumZoom(10, 0)).toBe(9)
    expect(terrariumZoom(10, 60)).toBe(8)
    expect(terrariumZoom(10, 80)).toBe(6)
    expect(terrariumZoom(0, 0)).toBe(0)
    expect(terrariumZoom(1, 89)).toBe(0)
  })

  it('places Web Mercator pixels of 512 px tiles', () => {
    expect(mercatorPixel(0, 0, 0)).toEqual({x: 256, y: 256})
    const p = mercatorPixel(-180, 90, 2)
    expect(p.x).toBe(0)
    expect(p.y).toBeCloseTo(0, 6)
  })

  it('samples a heightmap edge to edge, bilinear, from the tiles under it', () => {
    // A ramp east: each pixel's height its global column.
    const zoom = 1
    const tile = (x) => {
      const t = new Float32Array(TERRARIUM_TILE * TERRARIUM_TILE)
      for (let i = 0; i < t.length; i++) {
        t[i] = (x * TERRARIUM_TILE) + (i % TERRARIUM_TILE)
      }
      return t
    }
    // The globe's level 1 tile (0, 0): 180°W to 90°W, 0° to 90°N.
    const rect = {west: -180, south: 0, east: -90, north: 90}
    // The equator's samples read the row below it too, in the next tile.
    expect(terrariumTilesFor(rect, zoom)).toEqual([{x: 0, y: 0}, {x: 0, y: 1}])
    const heights = sampleHeights(rect, zoom, (x) => tile(x), 5)
    expect(heights.length).toBe(25)
    // Columns 0, 128, 256, 384 and 512 px of the world's 1024, between
    // pixel centres and clamped at the edges.
    expect([...heights.slice(0, 5)]).toEqual([0, 63.5, 127.5, 191.5, 255.5])
    expect(heights[20]).toBe(0)
    expect(terrariumTilesFor({west: -170, south: 10, east: -100, north: 80}, zoom)).toEqual([{x: 0, y: 0}])
    expect(terrariumTilesFor({west: -10, south: -10, east: 10, north: 10}, zoom).length).toBe(4)
    expect(HEIGHTMAP_SIZE).toBe(129)
  })

  it('knows what the source can\'t have: past its last zoom, and under a 404 past its global zoom', () => {
    const missing = new Set(['14/100/200'])
    expect(knownMissing(missing, MAPTERHORN_MAX_ZOOM + 1, 0, 0)).toBe(true)
    expect(knownMissing(missing, 14, 100, 200)).toBe(true)
    expect(knownMissing(missing, 16, 401, 803)).toBe(true)
    expect(knownMissing(missing, 16, 404, 803)).toBe(false)
    expect(knownMissing(missing, 12, 25, 50)).toBe(false)
  })
})


describe('USGS imagery in the United States only', () => {
  it('covers the states and territories', () => {
    const places = {
      kansas: [-98.5, 38.5], newYork: [-73.99, 40.75], miami: [-80.19, 25.77], seattle: [-122.33, 47.61],
      honolulu: [-157.86, 21.31], anchorage: [-149.9, 61.22], juneau: [-134.42, 58.3], attu: [173.2, 52.9],
      sanJuan: [-66.1, 18.45], stThomas: [-64.93, 18.34], elPaso: [-106.44, 31.76], brownsville: [-97.5, 25.9],
      bangor: [-68.77, 44.8], duluth: [-92.1, 46.79],
    }
    for (const [name, [lon, lat]] of Object.entries(places)) {
      expect({name, in: inUnitedStates(lon, lat)}).toEqual({name, in: true})
    }
  })

  it('leaves out the rest of the world, and the cities across the borders it can', () => {
    const places = {
      paris: [2.35, 48.85], london: [-0.13, 51.5], tokyo: [139.7, 35.7], mexicoCity: [-99.13, 19.43],
      monterrey: [-100.3, 25.67], toronto: [-79.38, 43.65], montreal: [-73.57, 45.5], ottawa: [-75.7, 45.42],
      vancouver: [-123.12, 49.28], winnipeg: [-97.14, 49.9], nassau: [-77.35, 25.05], havana: [-82.37, 23.11],
    }
    for (const [name, [lon, lat]] of Object.entries(places)) {
      expect({name, in: inUnitedStates(lon, lat)}).toEqual({name, in: false})
    }
  })

  it('has well-formed boxes, and the service\'s y-before-x template', () => {
    for (const [w, s, e, n] of US_REGIONS) {
      expect(w).toBeLessThan(e)
      expect(s).toBeLessThan(n)
      expect(w).toBeGreaterThanOrEqual(-180)
      expect(e).toBeLessThanOrEqual(180)
    }
    expect(USGS_IMAGERY_URL.endsWith('/tile/{z}/{y}/{x}')).toBe(true)
  })
})


describe('the free tiles\' credits, as a host receives them', () => {
  it('are links, which the guest sends as {text, href}, without Cesium\'s delimiters', () => {
    expect(creditHtml(FREE_CREDITS.mapterhorn)).toBe('<a href="https://mapterhorn.com/attribution" target="_blank" ' +
      'rel="noopener">© Mapterhorn; Copernicus DEM GLO-30 and national sources</a>')
    expect(creditHtml({text: 'a < b & c', href: 'https://x.example/?a="b"'}))
        .toBe('<a href="https://x.example/?a=&quot;b&quot;" target="_blank" rel="noopener">a &lt; b &amp; c</a>')
    // Cesium's on-screen credits, as its container holds them.
    const link = ({text, href}) => ({tagName: 'A', textContent: text, href, querySelector: () => null})
    const delimiter = {tagName: 'SPAN', textContent: ' • ', classList: {contains: (c) => c === 'cesium-credit-delimiter'}}
    const [a, b, c] = Object.values(FREE_CREDITS).map(link)
    const root = {tagName: 'DIV', children: [{tagName: 'SPAN', children: [a, delimiter, b, delimiter, c]}]}
    expect(creditsOf(root)).toEqual([
      {text: 'Blue Marble Next Generation: NASA Earth Observatory',
        href: 'https://visibleearth.nasa.gov/collection/1484/blue-marble'},
      {text: 'USDA, USGS The National Map: Orthoimagery',
        href: 'https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map'},
      {text: '© Mapterhorn; Copernicus DEM GLO-30 and national sources', href: 'https://mapterhorn.com/attribution'},
    ])
  })
})
