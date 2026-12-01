import {describe, expect, it} from 'bun:test'
import {readFileSync} from 'node:fs'
import {
  ATLAS_HEIGHT, ATLAS_WIDTH, CAP_ROWS, FRAME_BYTES, atlasFilePath, blendInto, bracket, frameDates, frameFromMap,
  recordFrames,
} from './atlas.js'
import {MAP_HEIGHT, MAP_WIDTH} from './seaIceSource.js'


const ms = (iso) => Date.parse(iso)
// A small index of the atlas's shape: two monthly years, a weekly one, the median year.
const index = {
  years: {
    2014: {dates: frameDates(2014, 'monthly')},
    2015: {dates: frameDates(2015, 'monthly')},
    2016: {dates: frameDates(2016, 'weekly', '2016-03-01')},
  },
  median: {dates: frameDates(2001, 'weekly').map((d) => d.slice(5))},
}


describe('frameDates', () => {
  it('weekly: 52 from 1 January, every 7 days; monthly: the 15ths', () => {
    const w = frameDates(2016, 'weekly')
    expect(w.length).toBe(52)
    expect(w[0]).toBe('2016-01-01')
    expect(w[1]).toBe('2016-01-08')
    expect(w[51]).toBe('2016-12-23')
    expect(frameDates(2015, 'monthly')[11]).toBe('2015-12-15')
    expect(frameDates(2026, 'weekly', '2026-11-29').length).toBe(48)
  })
})


describe('frameFromMap', () => {
  it('halves the caps, 2 × 2 averaged, north rows then south', () => {
    const map = new Uint8Array(MAP_WIDTH * MAP_HEIGHT)
    // The top left 2 × 2 block: 0, 100, 200, 255 → 139 (rounded).
    map[0] = 0
    map[1] = 100
    map[MAP_WIDTH] = 200
    map[MAP_WIDTH + 1] = 255
    // The bottom row's last pixel: the south cap's last row, last column.
    map[(MAP_HEIGHT * MAP_WIDTH) - 1] = 255
    // The equator: not stored.
    map[(MAP_HEIGHT / 2) * MAP_WIDTH] = 255
    const f = frameFromMap(map)
    expect(f.length).toBe(FRAME_BYTES)
    expect(f[0]).toBe(139)
    expect(f[FRAME_BYTES - 1]).toBe(64)
    expect(f.reduce((a, b) => a + b, 0)).toBe(139 + 64)
  })
})


describe('blendInto', () => {
  it('mixes two frames by the share, into the caps of a whole picture', () => {
    const a = new Uint8Array(FRAME_BYTES).fill(0)
    const b = new Uint8Array(FRAME_BYTES).fill(200)
    const out = new Uint8Array(ATLAS_WIDTH * ATLAS_HEIGHT)
    blendInto(a, b, 0.25, out)
    expect(out[0]).toBe(50)
    // The south cap starts CAP_ROWS rows from the bottom.
    expect(out[(ATLAS_HEIGHT - CAP_ROWS) * ATLAS_WIDTH]).toBe(50)
    // Between the caps: untouched.
    expect(out[(ATLAS_HEIGHT / 2) * ATLAS_WIDTH]).toBe(0)
    blendInto(a, b, 1, out)
    expect(out[0]).toBe(200)
  })
})


describe('bracket', () => {
  it('inside the record: the frames either side and the share between', () => {
    const r = bracket(index, ms('2015-06-30T00:00:00Z'))
    expect(r.median).toBe(false)
    expect([r.a.date, r.b.date]).toEqual(['2015-06-15', '2015-07-15'])
    expect(r.w).toBeCloseTo(15 / 30, 6)
    expect(r.a.file).toBe('2015')
    expect(r.a.i).toBe(5)
  })

  it('across a year\'s end and from monthly to weekly', () => {
    const r = bracket(index, ms('2015-12-24T12:00:00Z'))
    expect([r.a.date, r.b.date, r.b.file, r.b.i]).toEqual(['2015-12-15', '2016-01-01', '2016', 0])
    expect(r.w).toBeCloseTo(9.5 / 17, 6)
    const f = recordFrames(index)
    expect(f[f.length - 1].date).toBe('2016-02-26')
  })

  it('outside the record: the median year by day of year, wrapping', () => {
    const before = bracket(index, ms('1961-03-08T00:00:00Z'))
    expect(before.median).toBe(true)
    expect([before.a.date, before.b.date]).toEqual(['03-05', '03-12'])
    expect(before.w).toBeCloseTo(3 / 7, 6)
    expect(before.a.file).toBe('median')
    // After the record's last frame (2016-02-26), and across 31 December.
    const late = bracket(index, ms('2030-12-29T00:00:00Z'))
    // The median's slots are dated on a common year (2001): its last is 24 December.
    expect([late.a.date, late.b.date]).toEqual(['12-24', '01-01'])
    expect(late.w).toBeCloseTo(5 / 8, 6)
    const jan1 = bracket(index, ms('2030-01-01T00:00:00Z'))
    expect([jan1.a.date, jan1.w]).toEqual(['01-01', 0])
  })

  it('the files\' paths', () => {
    expect(atlasFilePath('1987')).toBe('large/earth/seaice/v1/1987.atlas')
  })
})


describe('the built atlas', () => {
  // Read from LFS; a checkout without git-lfs has a pointer, and skips.
  let built = null
  try {
    const text = readFileSync(new URL('../../../public/large/earth/seaice/v1/index.json', import.meta.url), 'utf8')
    built = text.startsWith('{') ? JSON.parse(text) : null
  } catch {
    built = null
  }
  it.skipIf(!built)('covers the record: monthly from 1978-11, weekly from 2016, SSM/I\'s gap left out', () => {
    expect(built.years['1978'].dates[0]).toBe('1978-11-15')
    expect(built.years['2016'].dates.length).toBe(52)
    expect(built.years['1987'].dates).not.toContain('1987-12-15')
    expect(built.median.dates.length).toBe(52)
    expect(bracket(built, ms('1987-12-20T00:00:00Z')).b.date).toBe('1988-01-15')
  })
})
