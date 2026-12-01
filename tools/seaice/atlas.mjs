#!/usr/bin/env node
/**
 * Build Earth's sea ice atlas (design/Cryosphere.md, phase 2; Planet.md,
 * "The atlas") from NASA GIBS, with the app's own decoding: each frame's
 * day is fetched, decoded and built as SeaIceMap builds a day
 * (seaice/seaIceSource.js: tilesOf, buildMap, daysToTry), then halved to
 * the atlas's caps (seaice/atlas.js).
 *
 *   bun tools/seaice/atlas.mjs [--latest YYYY-MM-DD] [--out dir] [--offline]
 *
 * Tiles are kept in tools/seaice/.cache (by their URL), so a rerun asks GIBS
 * only for what it hasn't; --offline asks for nothing.  Fetched with curl,
 * which goes through the sandbox's proxy as configured.
 */
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {gzipSync} from 'node:zlib'
import {decodeIndexedPng} from '../../js/scene/seaice/png.js'
import {
  MIN_ICE_PIXELS, SSMIS_FROM, buildMap, daysToTry, seaIceSource, tilesOf,
} from '../../js/scene/seaice/seaIceSource.js'
import {
  ATLAS_HEIGHT, ATLAS_VERSION, ATLAS_WIDTH, CAP_ROWS, FRAME_BYTES, MEDIAN_YEARS, WEEKLY_FROM,
  frameDates, frameFromMap,
} from '../../js/scene/seaice/atlas.js'


const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')
const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : fallback
}
const offline = args.includes('--offline')
const latest = arg('--latest', seaIceSource(Date.now(), Date.now()).date)
const outDir = arg('--out', join(root, `public/large/earth/seaice/v${ATLAS_VERSION}`))
const cacheDir = join(here, '.cache')
const CONCURRENCY = 8


/**
 * @param {string} url
 * @returns {Promise<?Uint8Array>} A tile's palette indices, from the cache or
 *   GIBS; null if GIBS has none
 */
async function tile(url) {
  const file = join(cacheDir, `${createHash('sha1').update(url).digest('hex')}.png`)
  if (!existsSync(file)) {
    if (offline) {
      return null
    }
    const ok = await new Promise((resolve) => {
      execFile('curl', ['-sf', '--retry', '2', '-m', '60', '-o', file, url], (err) => resolve(!err))
    })
    if (!ok) {
      return null
    }
  }
  try {
    return (await decodeIndexedPng(new Uint8Array(readFileSync(file)))).indices
  } catch {
    return null
  }
}


/**
 * @param {string} date A frame's date
 * @returns {Promise<{frame: Uint8Array, day: ?string}>} Its frame, from the
 *   day or the nearest before it GIBS has whole (as SeaIceMap.load); the
 *   day used, or null and an empty frame if none
 */
async function frameOf(date) {
  let best = null
  for (const day of daysToTry({date})) {
    const tiles = await Promise.all(tilesOf(day).map((s) => tile(s.url)))
    const built = buildMap(day, tiles)
    const whole = built.missing === 0 && built.icePixels >= MIN_ICE_PIXELS
    if (whole || built.icePixels > (best?.built.icePixels ?? 0)) {
      best = {day, built}
    }
    if (whole) {
      break
    }
  }
  if (!best || best.built.icePixels === 0) {
    return {frame: new Uint8Array(FRAME_BYTES), day: null}
  }
  return {frame: frameFromMap(best.built.map), day: best.day}
}


/**
 * @param {Array} items
 * @param {function(*): Promise} fn
 * @returns {Promise<Array>}
 */
async function mapLimit(items, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({length: CONCURRENCY}, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }))
  return out
}


mkdirSync(cacheDir, {recursive: true})
mkdirSync(outDir, {recursive: true})
const index = {
  version: ATLAS_VERSION, width: ATLAS_WIDTH, height: ATLAS_HEIGHT, capRows: CAP_ROWS, latest,
  source: 'NASA GIBS: GHRSST_L4_MUR25_Sea_Ice_Concentration from 2002-09-01, SSMIS_Sea_Ice_Concentration before',
  years: {}, median: null,
}
const weekly = {}
const firstYear = Number(SSMIS_FROM.slice(0, 4))
const lastYear = Number(latest.slice(0, 4))
for (let year = firstYear; year <= lastYear; year++) {
  const cadence = year >= WEEKLY_FROM ? 'weekly' : 'monthly'
  const dates = frameDates(year, cadence, latest).filter((d) => d >= SSMIS_FROM)
  if (dates.length === 0) {
    continue
  }
  const t0 = Date.now()
  const all = await mapLimit(dates, frameOf)
  const missing = dates.filter((d, i) => !all[i].day)
  // A frame GIBS has no day for (SSM/I's gap, 1987-12-03 to 1988-01-12) is
  // left out, not stored empty: the blend bridges the frames either side.
  const kept = dates.map((date, i) => ({date, ...all[i]})).filter((f) => f.day)
  writeFileSync(join(outDir, `${year}.atlas`), gzipSync(Buffer.concat(kept.map((f) => f.frame)), {level: 9}))
  index.years[year] = {cadence, dates: kept.map((f) => f.date), days: kept.map((f) => f.day)}
  if (cadence === 'weekly') {
    // By slot, for the median: a missing slot is undefined.
    weekly[year] = dates.map((d, i) => (all[i].day ? all[i].frame : undefined))
  }
  console.log(`${year}: ${dates.length} ${cadence} frames${missing.length ? `, ${missing.length} with no data, left out (${missing.join(', ')})` : ''}, ` +
    `${((Date.now() - t0) / 1000).toFixed(1)} s`)
}

// The median year: each weekly slot's per-pixel median over MEDIAN_YEARS.
const medianYears = Object.keys(weekly).map(Number).filter((y) => y >= MEDIAN_YEARS[0] && y <= MEDIAN_YEARS[1])
const slots = frameDates(2001, 'weekly').map((d) => d.slice(5))
const median = []
const values = new Uint8Array(medianYears.length)
for (let s = 0; s < slots.length; s++) {
  const frame = new Uint8Array(FRAME_BYTES)
  const have = medianYears.filter((y) => weekly[y][s])
  for (let p = 0; p < FRAME_BYTES; p++) {
    have.forEach((y, k) => {
      values[k] = weekly[y][s][p]
    })
    const v = values.subarray(0, have.length).sort()
    const n = v.length
    frame[p] = n === 0 ? 0 : (n % 2 ? v[(n - 1) / 2] : (v[(n / 2) - 1] + v[n / 2] + 1) >> 1)
  }
  median.push(frame)
}
writeFileSync(join(outDir, 'median.atlas'), gzipSync(Buffer.concat(median), {level: 9}))
index.median = {years: [medianYears[0], medianYears[medianYears.length - 1]], dates: slots}
writeFileSync(join(outDir, 'index.json'), `${JSON.stringify(index)}\n`)
console.log(`median year from ${medianYears.join(', ')}; wrote ${outDir}`)
