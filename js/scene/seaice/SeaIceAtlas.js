import {ATLAS_DIR, FRAME_BYTES, atlasFilePath, blendInto, bracket} from './atlas.js'


/**
 * The bundled sea ice atlas, loaded and blended (atlas.js; Planet.md, "The
 * atlas"): the frame for any time, mixed from the two either side of it,
 * as fast as a clock running at days a second asks.  Its files load on
 * demand, a year's at a time (about 1.1 MB weekly, 0.27 MB monthly), and
 * the next year's is fetched before it's needed; a few are kept.  In the
 * sea ice's chunk, so it imports nothing of the first load's: the data's
 * base is handed in (`url`, dataUrl), as the guest page hands in its host's.
 */
export default class SeaIceAtlas {
  /**
   * @param {object} opts
   * @param {function(string): string} opts.url A path under the data's base
   *   to its URL (dataUrl)
   * @param {function(string): Promise<Uint8Array>} [opts.fetchBytes] A
   *   file's bytes, ungzipped; for tests
   * @param {function(string): Promise<object>} [opts.fetchJson]
   * @param {number} [opts.keep] Files kept
   */
  constructor({url, fetchBytes = fetchGunzipped, fetchJson = fetchIndex, keep = FILES_KEPT}) {
    this.url = url
    this.fetchBytes = fetchBytes
    this.fetchJson = fetchJson
    this.keep = keep
    this.index = null
    this.failed = false
    this._indexLoad = null
    // file → {bytes, used} once in, {loading} while it loads.
    this._files = new Map()
    this._use = 0
  }


  /**
   * Write the frame for a time into a picture, if its files are in; start
   * loading what isn't (and the next file on).
   *
   * @param {number} ms The simulation time
   * @param {Uint8Array} out ATLAS_WIDTH × ATLAS_HEIGHT; only the caps' rows are written
   * @returns {?object} bracket's ({a, b, w, median}) if written, else null
   */
  frameInto(ms, out) {
    if (!this.index) {
      this._loadIndex()
      return null
    }
    const br = bracket(this.index, ms)
    const fa = this._file(br.a.file)
    const fb = br.b.file === br.a.file ? fa : this._file(br.b.file)
    this._prefetch(br.b.file)
    if (!fa || !fb) {
      return null
    }
    const frame = (bytes, i) => bytes.subarray(i * FRAME_BYTES, (i + 1) * FRAME_BYTES)
    blendInto(frame(fa, br.a.i), frame(fb, br.b.i), br.w, out)
    return br
  }


  /**
   * Load the index once.  A failure is said once, and tried again RETRY_MS
   * on (the network can drop one; a page's first ask can race its data's
   * base being set); until then the day's map holds while the clock steps.
   */
  _loadIndex() {
    if (this._indexLoad) {
      return
    }
    this._indexLoad = this.fetchJson(this.url(`${ATLAS_DIR}/index.json`)).then((index) => {
      this.index = index
    }).catch((err) => {
      if (!this.failed) {
        console.warn('[sea ice] couldn\'t load the sea ice atlas; the day\'s map holds while the clock steps', err)
      }
      this.failed = true
      setTimeout(() => {
        this._indexLoad = null
      }, RETRY_MS)
    })
  }


  /**
   * @param {string} file A year, or 'median'
   * @returns {?Uint8Array} Its bytes if in; starts its load if not
   */
  _file(file) {
    const entry = this._files.get(file)
    if (entry?.bytes) {
      entry.used = ++this._use
      return entry.bytes
    }
    if (!entry) {
      const loading = this.fetchBytes(this.url(atlasFilePath(file))).then((bytes) => {
        this._files.set(file, {bytes, used: ++this._use})
        this._evict()
      }).catch((err) => {
        console.warn(`[sea ice] couldn't load the atlas's ${file}`, err)
        // Tried again on the next ask, a few seconds on.
        setTimeout(() => this._files.delete(file), RETRY_MS)
      })
      this._files.set(file, {loading})
    }
    return null
  }


  /**
   * Fetch the year after a file's ahead of need: a clock at 30 days a second
   * crosses a year in 12 s, and a weekly year is about a second's download.
   *
   * @param {string} file
   */
  _prefetch(file) {
    const year = Number(file)
    if (Number.isFinite(year) && this.index.years[year + 1]) {
      this._file(String(year + 1))
    }
  }


  /** Drop the least recently used files past `keep`. */
  _evict() {
    const held = [...this._files.entries()].filter(([, e]) => e.bytes)
    held.sort((x, y) => x[1].used - y[1].used)
    while (held.length > this.keep) {
      this._files.delete(held.shift()[0])
    }
  }
}


const FILES_KEPT = 4
const RETRY_MS = 5000


/**
 * @param {string} url
 * @returns {Promise<Uint8Array>} The gzipped file's bytes, ungzipped
 */
async function fetchGunzipped(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`)
  }
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}


/**
 * @param {string} url
 * @returns {Promise<object>}
 */
async function fetchIndex(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`)
  }
  return response.json()
}
