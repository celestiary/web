import {MAP_HEIGHT, MAP_WIDTH} from './seaIceSource.js'


/**
 * The sea ice atlas (design/Cryosphere.md, phase 2; Planet.md, "The
 * atlas"): the record's concentration in frames, bundled, for a clock that
 * runs faster than GIBS can be asked (Earth breathing steps 30 days a
 * second) and for dates outside the record.  Pure: the format, the frames
 * either side of a date and their blend.  Built by tools/seaice/atlas.mjs;
 * read by SeaIceAtlas.js.
 *
 * A frame is the polar caps of the day's map (seaIceSource.js), halved:
 * 640 × 320 equirectangular at 0.5625°, north at row 0 as the map is, of
 * which only the rows poleward of 36° are stored (CAP_ROWS each, 96 rows:
 * the Bohai Sea's ice reaches 38° N, the Caspian's 45°, the Southern
 * Ocean's 55° S).  122,880 bytes a frame, concentration × 255.
 *
 * Frames: weekly (days 1, 8, ... 358 of each year) from WEEKLY_FROM to the
 * build's latest day; monthly (the 15th) before it, back to the record's
 * start; and a median year (each weekly slot's per-pixel median over
 * MEDIAN_YEARS), for dates outside the record.  One file a year
 * (`<year>.atlas`, its frames in order, gzipped) and `index.json`.
 */


export const ATLAS_WIDTH = MAP_WIDTH / 2
export const ATLAS_HEIGHT = MAP_HEIGHT / 2
/** Rows of each cap, 90° to 36°. */
export const CAP_ROWS = 96
export const FRAME_BYTES = ATLAS_WIDTH * CAP_ROWS * 2
export const ATLAS_VERSION = 1
export const ATLAS_DIR = `large/earth/seaice/v${ATLAS_VERSION}`

export const WEEKLY_FROM = 2016
export const MEDIAN_YEARS = [2016, 2025]
const DAY_MS = 86400 * 1000


/**
 * @param {number} year
 * @param {'weekly'|'monthly'} cadence
 * @param {string} [notAfter] YYYY-MM-DD: the last day there's data for
 * @returns {Array<string>} The year's frame dates, YYYY-MM-DD
 */
export function frameDates(year, cadence, notAfter = '9999-12-31') {
  const out = []
  if (cadence === 'weekly') {
    const jan1 = Date.UTC(year, 0, 1)
    for (let d = 0; d < 358; d += 7) {
      out.push(new Date(jan1 + (d * DAY_MS)).toISOString().slice(0, 10))
    }
  } else {
    for (let m = 1; m <= 12; m++) {
      out.push(`${year}-${String(m).padStart(2, '0')}-15`)
    }
  }
  return out.filter((d) => d <= notAfter)
}


/**
 * A frame from a day's map: its caps, each 2 × 2 block averaged.
 *
 * @param {Uint8Array} map seaIceSource's buildMap, MAP_WIDTH × MAP_HEIGHT
 * @returns {Uint8Array} FRAME_BYTES: the north cap's rows, then the south's
 */
export function frameFromMap(map) {
  const out = new Uint8Array(FRAME_BYTES)
  for (let r = 0; r < CAP_ROWS * 2; r++) {
    const ay = r < CAP_ROWS ? r : ATLAS_HEIGHT - (CAP_ROWS * 2) + r
    const my = ay * 2
    for (let x = 0; x < ATLAS_WIDTH; x++) {
      const i = (my * MAP_WIDTH) + (x * 2)
      const sum = map[i] + map[i + 1] + map[i + MAP_WIDTH] + map[i + MAP_WIDTH + 1]
      out[(r * ATLAS_WIDTH) + x] = (sum + 2) >> 2
    }
  }
  return out
}


/**
 * Two frames mixed, into a whole atlas-sized picture (the caps' rows; the
 * rows between are left as they are, 0).
 *
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @param {number} w b's share, 0 to 1
 * @param {Uint8Array} out ATLAS_WIDTH × ATLAS_HEIGHT
 * @returns {Uint8Array} out
 */
export function blendInto(a, b, w, out) {
  const southStart = (ATLAS_HEIGHT - CAP_ROWS) * ATLAS_WIDTH
  const capBytes = CAP_ROWS * ATLAS_WIDTH
  const wb = Math.round(Math.min(1, Math.max(0, w)) * 256)
  const wa = 256 - wb
  for (let i = 0; i < FRAME_BYTES; i++) {
    const o = i < capBytes ? i : southStart + (i - capBytes)
    out[o] = ((a[i] * wa) + (b[i] * wb) + 128) >> 8
  }
  return out
}


/**
 * @param {string} date YYYY-MM-DD
 * @returns {number} Its UTC midnight, ms
 */
function dayMs(date) {
  return Date.parse(`${date}T00:00:00Z`)
}


/**
 * The frames either side of a time, from the atlas's index.  Inside the
 * record (from its first frame to its last), the record's own frames;
 * outside it, the median year's, by day of year, wrapping at the year's
 * end.
 *
 * @param {object} index The atlas's index.json: {years: {<year>: {dates}},
 *   median: {dates}}
 * @param {number} ms The simulation time
 * @returns {{a: {file: string, i: number, date: string}, b: object, w: number,
 *   median: boolean}} The two frames (each its file's key, its place in
 *   it, its date) and b's share
 */
export function bracket(index, ms) {
  const frames = recordFrames(index)
  const first = dayMs(frames[0].date)
  const last = dayMs(frames[frames.length - 1].date)
  if (ms >= first && ms <= last) {
    let lo = 0
    let hi = frames.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (dayMs(frames[mid].date) <= ms) {
        lo = mid
      } else {
        hi = mid
      }
    }
    const ta = dayMs(frames[lo].date)
    const tb = dayMs(frames[hi].date)
    return {a: frames[lo], b: frames[hi], w: tb > ta ? (ms - ta) / (tb - ta) : 0, median: false}
  }
  return medianBracket(index, ms)
}


/**
 * @param {object} index
 * @param {number} ms
 * @returns {object} bracket's, from the median year
 */
function medianBracket(index, ms) {
  const dates = index.median.dates
  const year = new Date(ms).getUTCFullYear()
  const jan1 = Date.UTC(year, 0, 1)
  const yearLen = Date.UTC(year + 1, 0, 1) - jan1
  const t = ms - jan1
  const offsets = dates.map((d) => Date.UTC(2001, Number(d.slice(0, 2)) - 1, Number(d.slice(3, 5))) - Date.UTC(2001, 0, 1))
  const frame = (i) => ({file: 'median', i, date: dates[i]})
  let i = offsets.length - 1
  while (i >= 0 && offsets[i] > t) {
    i--
  }
  if (i < 0) {
    // Before the first slot: from last year's last.
    const span = offsets[0] + yearLen - offsets[offsets.length - 1]
    return {a: frame(offsets.length - 1), b: frame(0), w: (t + yearLen - offsets[offsets.length - 1]) / span, median: true}
  }
  if (i === offsets.length - 1) {
    const span = yearLen - offsets[i] + offsets[0]
    return {a: frame(i), b: frame(0), w: (t - offsets[i]) / span, median: true}
  }
  return {a: frame(i), b: frame(i + 1), w: (t - offsets[i]) / (offsets[i + 1] - offsets[i]), median: true}
}


const recordCache = new WeakMap()


/**
 * @param {object} index
 * @returns {Array<{file: string, i: number, date: string}>} Every frame of
 *   the record, in date order
 */
export function recordFrames(index) {
  let frames = recordCache.get(index)
  if (!frames) {
    frames = []
    for (const year of Object.keys(index.years).sort()) {
      index.years[year].dates.forEach((date, i) => frames.push({file: year, i, date}))
    }
    recordCache.set(index, frames)
  }
  return frames
}


/**
 * @param {string} file A year, or 'median'
 * @returns {string} Its path under the data's base
 */
export function atlasFilePath(file) {
  return `${ATLAS_DIR}/${file}.atlas`
}
