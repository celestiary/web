/**
 * What the Cesium guest page is loading, and what its frames wait on, for
 * its status (`cesium:status`'s `load`; design/CesiumGuest.md, "Never
 * waiting", #314).  With `?cesiumWait=0` on the maintainer's M2, at 377 m
 * over Australia with ion's terrain and imagery, Earth's tiles never read
 * loaded, and the guest's frames took four times as long as with the wait.
 * These say which of the candidates it is, from a `?perf=1` snapshot
 * (GuestPages.stats, `scene.cesiumGuests`):
 *   - tiles that load and are thrown away (the queues stay long while the
 *     requests started grow, or are cancelled);
 *   - a frame that waits on the GPU process, which the host's own frames
 *     share (the GL calls that read back, `syncMs`);
 *   - a main thread with no time between frames for the tiles' callbacks
 *     (`idleMs`, timed in guest.js);
 *   - views that differ frame to frame (`moved`).
 * Nothing here changes what the guest draws.
 */


/**
 * The WebGL calls that wait for the GPU process, which the guest's context
 * shares with the host's in Chromium (portal AGENTS.md: "a sync in one waits
 * on the other's queue too"): queries, a link's status, read-backs.
 */
export const SYNC_CALLS = [
  'getError', 'getParameter', 'checkFramebufferStatus', 'getShaderParameter', 'getProgramParameter',
  'getProgramInfoLog', 'getShaderInfoLog', 'readPixels', 'finish', 'clientWaitSync', 'getSyncParameter',
  'getUniformLocation', 'getAttribLocation', 'getActiveUniform', 'getActiveAttrib', 'getActiveUniforms',
  'getBufferSubData', 'getQueryParameter', 'getUniformBlockIndex', 'getActiveUniformBlockParameter',
  'getFramebufferAttachmentParameter', 'getTexParameter', 'getInternalformatParameter', 'getIndexedParameter',
  'isEnabled',
]


/**
 * Time the calls in SYNC_CALLS on a context's prototype (the page's own
 * WebGL2RenderingContext's: the recorder's shadow context is the page's one
 * real context, and it calls them through it).
 *
 * @param {object} proto A WebGL context prototype
 * @param {function(): number} [now] ms
 * @returns {{take: function(): {calls: number, ms: number, slowest: ?string}}}
 *   `take()` gives the calls and their ms since the last take, and the call
 *   that took longest in all, and starts again
 */
export function watchSyncCalls(proto, now = () => performance.now()) {
  // One object, so the wrappers made in the loop share it.
  const counts = {calls: 0, ms: 0, byName: new Map()}
  const note = (name, d) => {
    counts.calls++
    counts.ms += d
    counts.byName.set(name, (counts.byName.get(name) ?? 0) + d)
  }
  for (const name of SYNC_CALLS) {
    const call = proto?.[name]
    if (typeof call !== 'function') {
      continue
    }
    proto[name] = function(...args) {
      const t = now()
      try {
        return call.apply(this, args)
      } finally {
        note(name, now() - t)
      }
    }
  }
  return {
    take() {
      let slowest = null
      for (const [name, d] of counts.byName) {
        if (slowest === null || d > counts.byName.get(slowest)) {
          slowest = name
        }
      }
      const out = {calls: counts.calls, ms: round(counts.ms), slowest}
      Object.assign(counts, {calls: 0, ms: 0, byName: new Map()})
      return out
    },
  }
}


/**
 * How far a view moved from the one before: the camera's position, metres,
 * and its direction, degrees.  A still camera's views differ by float
 * noise; tiles that never settle on one would show here.
 *
 * @param {?object} last The view before (cesiumBody.applyView's), or null
 * @param {object} view
 * @returns {?{m: number, deg: number}} Null for the first
 */
export function viewMoved(last, view) {
  if (!last?.position || !last.direction || !view?.position || !view.direction) {
    return null
  }
  const m = Math.hypot(...view.position.map((x, i) => x - last.position[i]))
  const dot = view.direction.reduce((s, x, i) => s + (x * last.direction[i]), 0) /
    (Math.hypot(...view.direction) * Math.hypot(...last.direction))
  const deg = Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI
  return {m: round(m), deg: round(deg, 4)}
}


/**
 * What the body's Cesium is loading after a frame.
 *
 * @param {object} body cesiumBody.createWidget's
 * @param {object} [extra] Measured by the page: {sync, idleMs, moved}
 * @returns {object} {queue: [high, medium, low] (the globe's tiles waiting
 *   to load, as the frame left them; none for a tileset), rendered, cached
 *   (the globe's tiles rendered and kept), pending and processing (a
 *   tileset's), layers and layersAdded (imagery layers now, and added since
 *   the page loaded), requests (Cesium's RequestScheduler since the page
 *   loaded: active now, started, attempted, cancelled, failed), detail (ion's
 *   detail tiles made by the workers and waiting for them), frames, and the
 *   extra}
 */
export function loadOf(body, extra = {}) {
  const scene = body.widget?.scene
  const surface = scene?.globe?._surface
  const out = {frames: body.frames ?? 0}
  if (surface) {
    out.queue = [surface._tileLoadQueueHigh?.length ?? 0, surface._tileLoadQueueMedium?.length ?? 0,
      surface._tileLoadQueueLow?.length ?? 0]
    out.rendered = surface._tilesToRender?.length ?? 0
    out.cached = surface._tileReplacementQueue?.count ?? 0
  }
  const tiles = body.tileset?.statistics
  if (tiles) {
    out.pending = tiles.numberOfPendingRequests ?? 0
    out.processing = tiles.numberOfTilesProcessing ?? 0
  }
  const layers = body.widget?.imageryLayers
  if (layers) {
    out.layers = layers.length
    out.layersAdded = body.layersAdded ?? 0
  }
  const stats = body.Cesium?.RequestScheduler?.statistics
  if (stats) {
    out.requests = {
      active: stats.numberOfActiveRequests, started: stats.numberOfActiveRequestsEver,
      attempted: stats.numberOfAttemptedRequests, cancelled: stats.numberOfCancelledRequests + stats.numberOfCancelledActiveRequests,
      failed: stats.numberOfFailedRequests,
    }
  }
  const detail = detailWorkersOf(layers)
  if (detail) {
    out.detail = {made: detail.made, waiting: detail.pending.size + detail.workers.reduce((n, w) => n + w.queue.length, 0)}
  }
  return {...out, ...extra}
}


/**
 * Count the imagery layers added to a body's globe from now on (a layer
 * added reloads every tile's imagery: the sea ice's, a month's).
 *
 * @param {object} body
 */
export function countLayersAdded(body) {
  body.layersAdded = 0
  body.widget?.imageryLayers?.layerAdded?.addEventListener(() => {
    body.layersAdded++
  })
}


/**
 * @param {?object} layers A widget's imagery layers
 * @returns {?object} ion's detail workers (detailImagery.js DetailWorkers),
 *   once a detail layer's provider has made them
 */
function detailWorkersOf(layers) {
  for (let i = 0; i < (layers?.length ?? 0); i++) {
    const workers = layers.get(i)?.imageryProvider?.workers
    if (workers?.pending && workers.workers) {
      return workers
    }
  }
  return null
}


/**
 * @param {number} x
 * @param {number} [places]
 * @returns {number}
 */
function round(x, places = 2) {
  const f = 10 ** places
  return Math.round(x * f) / f
}
