import {describe, expect, it} from 'bun:test'
import SeaIceMap, {mapLimit} from './SeaIceMap.js'
import SeaIceAtlas from './SeaIceAtlas.js'
import {ATLAS_HEIGHT, ATLAS_WIDTH, FRAME_BYTES} from './atlas.js'
import {seaIceShaderMod, newSeaIceUniforms, setSeaIceMap, SEA_ICE_RGB} from './seaIceShader.js'
import {MAP_WIDTH, TILE_PX, seaIceSource} from './seaIceSource.js'


const NOW = Date.parse('2026-11-22T16:00:00Z')
// A tile of MUR25's palette index 91 (90%) everywhere, or of index 0 (no data: an empty day).
const iceTile = () => new Uint8Array(TILE_PX * TILE_PX).fill(91)
const emptyTile = () => new Uint8Array(TILE_PX * TILE_PX)


/**
 * @param {function(string): ?Uint8Array} tileOf url → tile
 * @returns {{fetchTile: Function, urls: Array<string>}}
 */
function fakeGibs(tileOf) {
  const urls = []
  return {urls, fetchTile: (url) => {
    urls.push(url)
    return Promise.resolve(tileOf(url))
  }}
}


describe('SeaIceMap.load', () => {
  it('a whole day goes in the texture in one upload, and its version moves on', async () => {
    const gibs = fakeGibs(() => iceTile())
    const map = new SeaIceMap({fetchTile: gibs.fetchTile, enabled: true})
    const ok = await map.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))
    expect(ok).toBe(true)
    expect(gibs.urls.length).toBe(6)
    expect(map.version).toBe(1)
    expect(map.texture.version).toBe(1) // needsUpdate
    expect(map.status).toMatchObject({date: '2026-03-10', record: 'mur', ready: true})
    expect(map.concentration[0]).toBe(Math.round(0.9 * 255))
  })

  it('a day GIBS answers with empty tiles gives way to the day before', async () => {
    const gibs = fakeGibs((url) => (url.includes('/2021-02-20/') ? emptyTile() : iceTile()))
    const map = new SeaIceMap({fetchTile: gibs.fetchTile, enabled: true})
    await map.load(seaIceSource(Date.parse('2021-02-20T12:00:00Z'), NOW))
    expect(map.status.date).toBe('2021-02-19')
    expect(map.status.tried.map((t) => t.date)).toEqual(['2021-02-20', '2021-02-19'])
  })

  it('a missing tile tries the days before, and keeps the one with most ice if none is whole', async () => {
    const gibs = fakeGibs((url) => (url.endsWith('/1/2.png') ? null : iceTile()))
    const map = new SeaIceMap({fetchTile: gibs.fetchTile, enabled: true})
    await map.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))
    expect(map.status.tried.length).toBe(4)
    expect(map.status.date).toBe('2026-03-10')
    expect(map.version).toBe(1)
  })

  it('no ice at all leaves the map as it was', async () => {
    const map = new SeaIceMap({fetchTile: () => Promise.resolve(null), enabled: true})
    const warn = console.warn
    console.warn = () => {}
    try {
      expect(await map.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))).toBe(false)
    } finally {
      console.warn = warn
    }
    expect(map.version).toBe(0)
  })

  it('a newer load stops an older one between days', async () => {
    const map = new SeaIceMap({fetchTile: () => Promise.resolve(emptyTile()), enabled: true})
    const first = map.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))
    map._generation++
    expect(await first).toBe(false)
  })
})


describe('SeaIceMap.update', () => {
  it('waits for the date to stand a second, and loads nothing in tests by default', () => {
    expect(new SeaIceMap().enabled).toBe(false)
    const loads = []
    const map = new SeaIceMap({enabled: true, fetchTile: () => Promise.resolve(iceTile())})
    map.load = (source) => {
      loads.push(source.date)
      return Promise.resolve(true)
    }
    const sim = Date.parse('2026-03-10T00:00:00Z')
    map.update(sim, NOW, 0)
    map.update(sim, NOW, 500)
    expect(loads).toEqual([])
    map.update(sim, NOW, 1001)
    map.update(sim, NOW, 2000)
    expect(loads).toEqual(['2026-03-10'])
    // A clock passing through days starts nothing.
    for (let d = 1; d < 20; d++) {
      map.update(sim + (d * 864e5), NOW, 2000 + (d * 100))
    }
    expect(loads.length).toBe(1)
  })
})


describe('SeaIceMap.show (the Cesium guest page\'s: the host\'s day)', () => {
  it('loads the day given at once, once, and ignores what isn\'t a day in a record', () => {
    const loads = []
    const map = new SeaIceMap({enabled: true, fetchTile: () => Promise.resolve(iceTile())})
    map.load = (source) => {
      loads.push(source)
      return Promise.resolve(true)
    }
    map.show('2026-03-09')
    map.show('2026-03-09')
    expect(loads).toEqual([{date: '2026-03-09', wanted: '2026-03-09', standin: null}])
    for (const bad of [null, undefined, 42, '', '1970-01-01', '2026-03-09/../x', '../2026-03-09']) {
      map.show(bad)
    }
    expect(loads).toHaveLength(1)
    // A new day from the host: loaded, as SSMIS's before MUR25's record.
    map.show('1995-04-15')
    expect(loads.map((s) => s.date)).toEqual(['2026-03-09', '1995-04-15'])
    // Disabled (bun's default): nothing.
    const off = new SeaIceMap()
    off.load = () => {
      throw new Error('loaded')
    }
    off.show('2026-03-09')
  })

  it('builds that day\'s map from its tiles', async () => {
    const gibs = fakeGibs(() => iceTile())
    const map = new SeaIceMap({fetchTile: gibs.fetchTile, enabled: true})
    map.show('2026-03-09')
    for (let i = 0; i < 200 && !map.status.ready; i++) {
      await new Promise((r) => setTimeout(r, 5))
    }
    expect(gibs.urls.every((u) => u.includes('/2026-03-09/'))).toBe(true)
    expect(map.status).toMatchObject({date: '2026-03-09', ready: true})
    expect(map.version).toBe(1)
  })
})


describe('the fade and the picture', () => {
  it('fades in from the first frame drawn once the scene is shown; whole if before', async () => {
    const map = new SeaIceMap({fetchTile: () => Promise.resolve(iceTile()), enabled: true, fadeInMs: 1000})
    expect(map.gain(0)).toBe(0)
    map.drawn(0) // nothing in yet: no fade starts
    expect(map.gain(500)).toBe(0)
    await map.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))
    map.drawn(1000)
    expect(map.gain(1000)).toBe(0)
    expect(map.gain(1500)).toBeCloseTo(0.5, 5)
    expect(map.gain(2000)).toBe(1)
    const early = new SeaIceMap({fetchTile: () => Promise.resolve(iceTile()), enabled: true, shown: () => false})
    await early.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))
    early.drawn(0)
    expect(early.gain(0)).toBe(1)
  })

  it('rgba: the ice\'s colour, concentration in alpha', async () => {
    const map = new SeaIceMap({fetchTile: () => Promise.resolve(iceTile()), enabled: true})
    await map.load(seaIceSource(Date.parse('2026-03-10T00:00:00Z'), NOW))
    const px = map.rgba(SEA_ICE_RGB)
    expect(px.length).toBe(MAP_WIDTH * 640 * 4)
    expect([...px.slice(0, 4)]).toEqual([...SEA_ICE_RGB, Math.round(0.9 * 255)])
  })

  it('mapLimit keeps the order and the limit', async () => {
    let inFlight = 0
    let most = 0
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      most = Math.max(most, ++inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight--
      return x * 2
    })
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14])
    expect(most).toBe(3)
  })
})


describe('seaIceShaderMod', () => {
  it('adds its uniforms and its step before the normal, leaving the chunk', () => {
    const map = new SeaIceMap()
    const uniforms = newSeaIceUniforms()
    expect(uniforms.uSeaIceMap.value.image.width).toBe(1) // the stand-in, no ice
    setSeaIceMap(uniforms, map)
    const shader = {uniforms: {}, fragmentShader: '#include <common>\nA\n#include <normal_fragment_begin>\nB'}
    seaIceShaderMod(uniforms)(shader)
    expect(shader.uniforms.uSeaIceMap.value).toBe(map.texture)
    expect(shader.fragmentShader).toContain('uniform sampler2D uSeaIceMap;')
    expect(shader.fragmentShader).toContain('metalnessFactor *= 1.0 - seaIce;')
    expect(shader.fragmentShader.indexOf('seaIce *=')).toBeLessThan(shader.fragmentShader.indexOf('#include <normal_fragment_begin>'))
    expect(shader.fragmentShader).toContain('#include <normal_fragment_begin>')
    // The ice's colour decoded from sRGB: 0xe2 is 0.76 linear.
    expect(uniforms.uSeaIceColor.value.x).toBeCloseTo(0.7605, 3)
  })
})


describe('the atlas while the clock steps', () => {
  const index = {
    years: {2026: {dates: ['2026-03-05', '2026-03-12']}},
    median: {dates: ['01-01', '07-01']},
  }
  const files = {
    2026: new Uint8Array(FRAME_BYTES * 2).fill(100, 0, FRAME_BYTES).fill(200, FRAME_BYTES),
    median: new Uint8Array(FRAME_BYTES * 2).fill(10, 0, FRAME_BYTES).fill(30, FRAME_BYTES),
  }
  const newAtlas = (fetched = []) => new SeaIceAtlas({
    url: (p) => `base/${p}`,
    fetchJson: () => Promise.resolve(index),
    fetchBytes: (url) => {
      fetched.push(url)
      return Promise.resolve(files[url.match(/(\w+)\.atlas$/)[1]])
    },
  })
  const settle = () => new Promise((r) => setTimeout(r, 0))

  it('blends the frames either side, once their files are in', async () => {
    const fetched = []
    const atlas = newAtlas(fetched)
    const out = new Uint8Array(ATLAS_WIDTH * ATLAS_HEIGHT)
    const t = Date.parse('2026-03-06T18:00:00Z') // a quarter of the way
    expect(atlas.frameInto(t, out)).toBe(null) // the index loads
    await settle()
    expect(atlas.frameInto(t, out)).toBe(null) // the year's file loads
    await settle()
    const br = atlas.frameInto(t, out)
    expect(br.w).toBeCloseTo(0.25, 6)
    expect(out[0]).toBe(125)
    expect(fetched).toEqual(['base/large/earth/seaice/v1/2026.atlas'])
    // Outside the record: the median year's.
    atlas.frameInto(Date.parse('1961-04-01T00:00:00Z'), out)
    await settle()
    expect(atlas.frameInto(Date.parse('1961-04-01T00:00:00Z'), out).median).toBe(true)
    expect(out[0]).toBeGreaterThan(10)
    expect(out[0]).toBeLessThan(30)
  })

  it('stepping shows the atlas\'s frame, a stopped clock the day\'s map once it\'s in', async () => {
    const tiles = []
    const map = new SeaIceMap({enabled: true, atlas: newAtlas(), fetchTile: (url) => {
      tiles.push(url)
      return Promise.resolve(iceTile())
    }})
    const t = Date.parse('2026-03-06T18:00:00Z')
    const NOW_ = Date.parse('2026-11-22T16:00:00Z')
    for (let i = 0; i < 3; i++) {
      map.update(t, NOW_, i, true)
      await settle()
    }
    expect(map.current).toBe(map.atlasTexture)
    expect(map.status.atlas).toMatchObject({a: '2026-03-05', b: '2026-03-12', median: false})
    expect(tiles.length).toBe(0) // nothing asked of GIBS while stepping
    const v = map.version
    map.update(t, NOW_, 10, true)
    expect(map.version).toBe(v) // the same frame: no upload
    // The clock stops: the atlas holds until the day's map is in, then the day's.
    map.update(t, NOW_, 100, false)
    expect(map.current).toBe(map.atlasTexture)
    map.update(t, NOW_, 1200, false)
    await new Promise((r) => setTimeout(r, 5))
    expect(map.current).toBe(map.texture)
    expect(map.status).toMatchObject({date: '2026-03-06', atlas: null})
    expect(map.picture(SEA_ICE_RGB).width).toBe(1280)
  })

  it('the atlas\'s picture for Cesium is the frame\'s size', async () => {
    const map = new SeaIceMap({enabled: true, atlas: newAtlas()})
    const t = Date.parse('2026-03-06T18:00:00Z')
    for (let i = 0; i < 3; i++) {
      map.showAtlas(t)
      await settle()
    }
    const pic = map.picture(SEA_ICE_RGB)
    expect([pic.width, pic.height]).toEqual([ATLAS_WIDTH, ATLAS_HEIGHT])
    expect(pic.data[3]).toBe(125)
  })
})


describe('the atlas\'s index', () => {
  it('a failed index is tried again, and said once', async () => {
    let asks = 0
    const atlas = new SeaIceAtlas({url: (p) => p, fetchBytes: () => Promise.resolve(new Uint8Array(0)),
      fetchJson: () => {
        asks++
        return Promise.reject(new Error('offline'))
      }})
    const warn = console.warn
    const warnings = []
    console.warn = (...a) => warnings.push(a)
    try {
      atlas.frameInto(0, new Uint8Array(1))
      await new Promise((r) => setTimeout(r, 0))
      atlas.frameInto(0, new Uint8Array(1))
      expect(asks).toBe(1) // not again at once
      atlas._indexLoad = null // as RETRY_MS on
      atlas.frameInto(0, new Uint8Array(1))
      await new Promise((r) => setTimeout(r, 0))
      expect(asks).toBe(2)
      expect(warnings.length).toBe(1)
    } finally {
      console.warn = warn
    }
  })
})
