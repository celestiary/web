#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {BLOCKED, CHROMIUM_ARGS, MACHINE_CHROMIUM, serve} from './serve.mjs'


/**
 * Late frames, corrected, measured (design/CesiumGuest.md, phase 2): how
 * near a guest page's frame composed for a camera it wasn't drawn for comes
 * to the guest's own frame there, by Cesium's exact depth, which the host
 * reads back from the depth texture Cesium's scene drew (GuestPages.depthOf).
 *
 * It serves docs/ as the app (127.0.0.1) and the guest page (localhost),
 * opens the view on the guest page, lets the tiles settle, pauses the clock
 * and freezes the guest's tile requests (RequestScheduler.maximumRequests 0),
 * so frames of one pose repeat exactly.  Then:
 *
 * - **held** (`--moves`): for each move of the camera from pose A to B (a
 *   turn where it is, a move along its axes, or both), the guest's own frame
 *   of B, in step (the truth); the guest held (no view posted, its frame of
 *   A re-run) and composed at B, corrected; and as it came
 *   (`guestReproject` off).  Each is compared with the truth over the
 *   middle 70% of the frame, by the distance its depth decodes to (the
 *   relative error's median and 95th percentile), and over the whole frame
 *   by the pixels where one has ground and the other none (the strip a move
 *   uncovers: Cesium culled its tiles to A's field).  Escaping draws would
 *   show as a large error with some pixels right, a wrong "before" as an
 *   error the same everywhere, float32 as one that grows with the move.
 * - **live** (`--live deg`): `?cesiumWait=0`, the camera turned `deg` and
 *   moved `--live-fwd` metres a frame by the render loop, with the clock
 *   running and the tiles streaming; each frame's depth against the
 *   ellipsoid's, ray by ray from Cesium's camera for that frame's camera
 *   (no ion here, so the ground is the ellipsoid), and the share of the
 *   ground with no depth (uncovered).  Whether each frame drained a new
 *   guest frame or re-ran the last, corrected.
 * - **zoom** (`--zoom km[,km...]`): `?cesiumWait=0` (`--wait ms`, or
 *   `--wait default` for the app's 30 and 100 ms), from the view (`--view
 *   earth-zoom`, the M2's) the camera dollied straight in or out through the
 *   app's wheel path (ThreeUi._applyAsymptoticZoom), its height times
 *   `--zoom-rate` a frame (1.25: 377 m to 300 km and back in 60 frames, a
 *   second at 60 fps), to each height in turn and back to the start, then
 *   `--hold` frames still (`--view earth-night-high --zoom 300` dives from
 *   2,670 km over the night side to 300 km and back, the M2's hole;
 *   `--zoom 300,4000,300` shakes); the clock running or paused (`--clock
 *   run|pause`), the tiles streaming.
 *   Per frame: the guest frame it showed (new or re-run), its age in frames
 *   and the height it was drawn for, how it was composed (on time,
 *   corrected, refused, uncorrectable, rescaled: GuestPages._correction),
 *   and how far Cesium's ground is from the ellipsoid's at this frame's
 *   camera, where celestiary draws its clouds and atmosphere: by Cesium's
 *   exact depth when the frame has one frustum, and for every frame by
 *   coverage (_cesiumRT's alpha against the ellipsoid's: the share of ground
 *   uncovered, the share drawn over sky, and the limb's offset in pixels);
 *   and the guest's own frusta by height; and the hole a frame drawn
 *   higher leaves round the point below once the camera is nearer its
 *   ground than the frame's near plane (the frame's near, the ground nearer
 *   than it, and how much of that Cesium's frame lacks: design/CesiumGuest.md,
 *   "A hole round the point below").  `--post-every n` posts a view at
 *   most every n frames, for guest frames as old as on a slower host;
 *   `--near s` is `?cesiumNear=s` (GuestPages.nearShare; 0 for Cesium's
 *   own near); `--unbounded` adds an external renderer with no bounds to the
 *   guest's Cesium, whose frusta then reach its camera's far plane, as the
 *   M2's frames from high up were (several frusta, uncorrectable).
 *
 * `--fine f` multiplies the views' detail (Cesium's screen-space error) by
 * f, for tiles as small as ion's terrain gives low down: the ellipsoid's at
 * the default detail are wide enough that a 10° turn uncovers nothing.
 * `--overscan k` is `?cesiumOverscan=k` (GuestPages.overscan).
 *
 * Needs a build in docs/ (`CESIUM_ION_TOKEN= yarn build`).
 *
 * Usage: yarn cesium-guest-late [--view earth-377m|earth-3km|earth-12km]
 *                               [--moves yaw:2,fwd:200,yawfwd:3:500,...]
 *                               [--live deg] [--live-fwd m] [--frames n]
 *                               [--zoom km[,km...]] [--zoom-rate f] [--wait ms|default]
 *                               [--clock run|pause]
 *                               [--post-every n] [--hold n] [--near s] [--unbounded]
 *                               [--fine f] [--overscan k] [--viewport WxH]
 *                               [--out file.json] [--docs dir] [--chromium path]
 *
 * Moves: `yaw:deg`, `pitch:deg`, `fwd:m`, `right:m`, `up:m` (camera axes),
 * `yawfwd:deg:m`.  It exits non-zero if a corrected frame's median error is
 * over 1e-3, or not under the uncorrected one's, or a live frame's over 2e-3
 * (the ellipsoid's tessellation leaves ~5e-4), or more than a tenth of a
 * zoom's frames were drawn where they had been (refused or uncorrectable),
 * or a zoom's frame lost more than 1% of its ground to its near plane.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VIEWS = {
  // The maintainer's M2 view over Australia (design/CesiumGuest.md).
  'earth-377m': '#sun/earth@-26.3439,133.7373,377m;t=9830.730137jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF',
  'earth-3km': '#sun/earth@-26.3439,133.7373,3km;t=9830.730137jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF',
  'earth-12km': '#sun/earth@25,-88,12km;t=2066.4167jd;cq=-0.3707,-0.4287,-0.0058,0.8239;fov=45deg;s=alpoU',
  // The M2's zoom out of the atmosphere and back (design/CesiumGuest.md).
  'earth-zoom': '#sun/earth@-26.3439,133.7373,377m;t=9830.731059jd;cq=0.1768,-0.3984,0.8294,0.3494;fov=45deg;s=alpoGLF',
  // The M2's hole: Earth's night side from 2,670 km, zoomed in and out fast
  // (design/CesiumGuest.md, "A hole round the point below").
  'earth-night-high': '#sun/earth@24.2273,75.1215,2.670829Mm;t=9832.290091jd;cq=-0.0138,0.9886,0.0146,0.1489;fov=45deg;s=alpoGiF',
}
const DEFAULT_MOVES = 'yaw:2,yaw:5,yaw:10,fwd:50,fwd:200,fwd:1000,right:200,up:100,yawfwd:3:500'
const HELD_LIMIT = 1e-3
const LIVE_LIMIT = 2e-3
const ZOOM_STALE_SHARE = 0.1
const ZOOM_HOLE_SHARE = 0.01


/**
 * @param {Array<string>} argv
 * @returns {object}
 */
function parseArgs(argv) {
  const opts = {view: 'earth-377m', moves: DEFAULT_MOVES, live: 0, liveFwd: 0, frames: 20, fine: 1, overscan: null,
    zoom: null, zoomRate: 1.25, clock: 'run', postEvery: 1, hold: 10, near: null, unbounded: false, wait: 0,
    viewport: [480, 300], out: null, docs: path.join(HERE, '..', '..', 'docs'),
    chromium: fs.existsSync(MACHINE_CHROMIUM) ? MACHINE_CHROMIUM : null}
  const keys = {'--view': 'view', '--moves': 'moves', '--out': 'out', '--docs': 'docs', '--chromium': 'chromium',
    '--clock': 'clock'}
  const numbers = {'--live': 'live', '--live-fwd': 'liveFwd', '--frames': 'frames', '--fine': 'fine', '--overscan': 'overscan',
    '--zoom-rate': 'zoomRate', '--post-every': 'postEvery', '--hold': 'hold', '--near': 'near'}
  for (let i = 0; i < argv.length; i += 2) {
    const [key, value] = [argv[i], argv[i + 1]]
    if (key === '--zoom') {
      opts.zoom = value.split(',').map((km) => Number(km) * 1000)
    } else if (key === '--wait') {
      opts.wait = value === 'default' ? 'default' : Number(value)
    } else if (key === '--unbounded') {
      opts.unbounded = true
      i--
    } else if (keys[key]) {
      opts[keys[key]] = value
    } else if (numbers[key]) {
      opts[numbers[key]] = Number(value)
    } else if (key === '--viewport') {
      opts.viewport = value.split('x').map(Number)
    } else {
      throw new Error(`unknown option ${key}`)
    }
  }
  if (!VIEWS[opts.view]) {
    throw new Error(`--view is one of ${Object.keys(VIEWS).join(', ')}`)
  }
  opts.moveList = opts.moves && !opts.zoom ? opts.moves.split(',').map(parseMove) : []
  return opts
}


/**
 * @param {string} s A move, as the header says
 * @returns {{name: string, yaw: number, pitch: number, t: Array<number>}}
 */
function parseMove(s) {
  const [kind, a, b] = s.split(':')
  const n = Number(a)
  const move = {name: s, yaw: 0, pitch: 0, t: [0, 0, 0]}
  if (kind === 'yaw') {
    move.yaw = n
  } else if (kind === 'pitch') {
    move.pitch = n
  } else if (kind === 'fwd') {
    move.t = [0, 0, -n]
  } else if (kind === 'right') {
    move.t = [n, 0, 0]
  } else if (kind === 'up') {
    move.t = [0, n, 0]
  } else if (kind === 'yawfwd') {
    move.yaw = n
    move.t = [0, 0, -Number(b)]
  } else {
    throw new Error(`unknown move ${s}`)
  }
  return move
}


/**
 * In the page: the measuring kit, on window.lateKit (installKit).  Reads
 * Cesium's exact depth for the last frame as distances along the view axis,
 * Cesium's frame's colour, compares them, and renders frames as the loop
 * draws them.
 */
function installKit() {
  const {ui} = window.c
  const L = ui.layers
  const body = L.bodies.earth
  const gl = ui.renderer.getContext()
  const shader = (type, src) => {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    return s
  }
  // The depth texture into a float target, a texel a pixel.
  const program = gl.createProgram()
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`))
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; uniform highp sampler2D t; out vec4 o;
    void main() { o = vec4(texelFetch(t, ivec2(gl_FragCoord.xy), 0).r, 0.0, 0.0, 1.0); }`))
  gl.linkProgram(program)
  let target = null
  const readDepth = () => {
    const exact = body.exactDepth
    if (!exact) {
      return null
    }
    const [w, h] = body.size
    ui.renderer.resetState()
    if (!target || target.w !== w || target.h !== h) {
      const texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h)
      const fb = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
      target = {fb, w, h}
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb)
    gl.viewport(0, 0, w, h)
    gl.useProgram(program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, exact.texture)
    gl.uniform1i(gl.getUniformLocation(program, 't'), 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    const out = new Float32Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out)
    ui.renderer.resetState()
    // Cesium's log depth to the distance along the view axis; NaN where
    // nothing was drawn.
    const d = new Float64Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const z = out[i * 4]
      d[i] = z >= 1 ? NaN : (2 ** (z * exact.logRange)) - 1 + exact.near
    }
    return {d, w, h, near: exact.near}
  }
  const readColour = () => {
    const rt = L._cesiumRT
    ui.renderer.resetState()
    gl.bindFramebuffer(gl.FRAMEBUFFER, ui.renderer.properties.get(rt).__webglFramebuffer)
    const c = new Uint8Array(rt.width * rt.height * 4)
    gl.readPixels(0, 0, rt.width, rt.height, gl.RGBA, gl.UNSIGNED_BYTE, c)
    ui.renderer.resetState()
    return {c, w: rt.width, h: rt.height}
  }
  const quantile = (sorted, q) => (sorted.length ?
    +sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].toExponential(2) : null)
  // Two depth maps: the relative error where both have ground over the
  // middle (margin each side), and the pixels where only one has, over all.
  const compareDepth = (a, b, margin = 0.15) => {
    if (!a || !b || a.w !== b.w || a.h !== b.h) {
      return null
    }
    const {w, h} = a
    const errs = []
    let uncovered = 0
    let ground = 0
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w) + x
        const [da, db] = [a.d[i], b.d[i]]
        ground += Number.isNaN(db) ? 0 : 1
        if (Number.isNaN(da) !== Number.isNaN(db)) {
          uncovered++
        } else if (!Number.isNaN(da) && x >= w * margin && x < w * (1 - margin) && y >= h * margin && y < h * (1 - margin)) {
          errs.push(Math.abs(da - db) / db)
        }
      }
    }
    errs.sort((p, q) => p - q)
    return {median: quantile(errs, 0.5), p95: quantile(errs, 0.95), n: errs.length, uncovered, ground}
  }
  const compareColour = (a, b, margin = 0.15) => {
    let sum = 0
    let n = 0
    for (let y = Math.floor(a.h * margin); y < a.h * (1 - margin); y++) {
      for (let x = Math.floor(a.w * margin); x < a.w * (1 - margin); x++) {
        const i = ((y * a.w) + x) * 4
        sum += Math.max(Math.abs(a.c[i] - b.c[i]), Math.abs(a.c[i + 1] - b.c[i + 1]), Math.abs(a.c[i + 2] - b.c[i + 2]))
        n++
      }
    }
    return +(sum / n).toFixed(3)
  }
  const draw = ui._drawFrame.bind(ui)
  // `n` frames as the loop draws them, `then` in the first's task; the last
  // frame read in the task that draws it.
  const frames = (n, then = null) => new Promise((resolve, reject) => {
    let k = 0
    const timer = setTimeout(() => reject(new Error('no frames')), 180000)
    ui._drawFrame = () => {
      if (k === 0) {
        then?.()
      }
      draw()
      if (++k === n) {
        ui._drawFrame = draw
        clearTimeout(timer)
        resolve({depth: readDepth(), colour: readColour()})
      }
    }
  })
  window.lateKit = {L, body, draw, readDepth, compareDepth, compareColour, frames}
}


/**
 * In the page: the held moves (the header).
 *
 * @param {Array<object>} moves
 * @returns {Promise<object>}
 */
async function heldMoves(moves) {
  const {L, body, compareDepth, compareColour, frames} = window.lateKit
  const {ui} = window.c
  const cam = ui.camera
  const [Q, V] = [cam.quaternion.constructor, cam.position.constructor]
  const pos0 = cam.position.clone()
  const quat0 = cam.quaternion.clone()
  let pose = {p: pos0, q: quat0}
  const keep = ui._keepAboveGround.bind(ui)
  ui._keepAboveGround = () => {
    cam.position.copy(pose.p)
    cam.quaternion.copy(pose.q)
    cam.updateMatrixWorld()
  }
  const setPose = (p) => {
    pose = p
  }
  const poseOf = (m) => {
    const q = quat0.clone()
        .multiply(new Q().setFromAxisAngle(new V(0, 1, 0), m.yaw * Math.PI / 180))
        .multiply(new Q().setFromAxisAngle(new V(1, 0, 0), m.pitch * Math.PI / 180))
    return {p: pos0.clone().add(new V(...m.t).applyQuaternion(quat0)), q}
  }
  window.c.shared.targets.tween = null
  L.guestWaitMs = 60000
  L.guestWaitUncorrectedMs = 60000
  const postViews = L.guests.postViews.bind(L.guests)
  const out = {height: body.heightM, overscan: L.guests.overscan(), moves: []}
  try {
    await frames(3)
    const a = await frames(2)
    out.near = a.depth?.near ?? null
    // The same pose again: what a frame of it varies by (nothing, frozen).
    out.repeat = compareDepth((await frames(2)).depth, a.depth)?.median ?? null
    if (out.overscan > 1) {
      // On time, overscanned against not: the field taken back exactly.
      const k = L.guests.overscanParam
      L.guests.overscanParam = 1
      await frames(3)
      const plain = await frames(2)
      L.guests.overscanParam = k
      await frames(3)
      out.onTimeOverscanned = compareDepth((await frames(2)).depth, plain.depth)
    }
    for (const m of moves) {
      const B = poseOf(m)
      pose = B
      await frames(2)
      const truth = await frames(2)
      pose = {p: pos0, q: quat0}
      await frames(3)
      // Held: no view goes, but the frame counts as one (GuestPages._correction).
      L.guests.postViews = () => {
        L.guests._tick++
      }
      const corrected = await frames(2, setPose.bind(null, B))
      L.guestReproject = false
      const uncorrected = await frames(2)
      L.guestReproject = true
      L.guests.postViews = postViews
      out.moves.push({move: m.name,
        corrected: {...compareDepth(corrected.depth, truth.depth), colour: compareColour(corrected.colour, truth.colour)},
        uncorrected: {...compareDepth(uncorrected.depth, truth.depth), colour: compareColour(uncorrected.colour, truth.colour)}})
      pose = {p: pos0, q: quat0}
    }
  } finally {
    ui._drawFrame = window.lateKit.draw
    ui._keepAboveGround = keep
    L.guests.postViews = postViews
  }
  return out
}


/**
 * In the page: the live run (the header).
 *
 * @param {{deg: number, fwd: number, n: number}} args
 * @returns {Promise<object>}
 */
async function liveRun({deg, fwd, n}) {
  const {L, body, draw, readDepth} = window.lateKit
  const {ui} = window.c
  const cam = ui.camera
  const [Q, V] = [cam.quaternion.constructor, cam.position.constructor]
  window.c.time.isPaused = false
  L.guestWaitMs = 0
  L.guestWaitUncorrectedMs = 0
  const radii = [6378137, 6378137, 6356752.314245179]
  // The distance along the view axis to the ellipsoid, pixel by pixel, from
  // Cesium's camera for this frame's camera.
  const ellipsoid = (w, h) => {
    const {p, r, u, d} = L._ecefCamera('earth', body.node)
    const sy = Math.tan(cam.fov * Math.PI / 360)
    const sx = sy * w / h
    const inv = radii.map((q) => 1 / (q * q))
    const out = new Float64Array(w * h)
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const vx = (((2 * (i + 0.5)) / w) - 1) * sx
        const vy = (((2 * (j + 0.5)) / h) - 1) * sy
        const dir = [0, 1, 2].map((k) => (r[k] * vx) + (u[k] * vy) + d[k])
        let [A, B, C] = [0, 0, -1]
        for (let k = 0; k < 3; k++) {
          A += dir[k] * dir[k] * inv[k]
          B += 2 * p[k] * dir[k] * inv[k]
          C += p[k] * p[k] * inv[k]
        }
        const disc = (B * B) - (4 * A * C)
        const t = (-B - Math.sqrt(disc)) / (2 * A)
        out[(j * w) + i] = disc < 0 || !(t > 0) ? NaN : t
      }
    }
    return out
  }
  const keep = ui._keepAboveGround.bind(ui)
  ui._keepAboveGround = () => {
    cam.quaternion.multiply(new Q().setFromAxisAngle(new V(0, 1, 0), deg * Math.PI / 180))
    if (fwd) {
      cam.position.add(new V(0, 0, -fwd).applyQuaternion(cam.quaternion))
    }
    cam.updateMatrixWorld()
    keep()
  }
  const rows = []
  let last = null
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no frames')), 600000)
      ui._drawFrame = () => {
        draw()
        const drained = body.receiver.drainedViews.join(',')
        const depth = readDepth()
        const row = {fresh: drained !== last, drained}
        last = drained
        if (depth) {
          const want = ellipsoid(depth.w, depth.h)
          const errs = []
          let uncovered = 0
          let ground = 0
          for (let i = 0; i < want.length; i++) {
            if (Number.isNaN(want[i])) {
              continue
            }
            ground++
            if (Number.isNaN(depth.d[i])) {
              uncovered++
            } else {
              errs.push(Math.abs(depth.d[i] - want[i]) / want[i])
            }
          }
          errs.sort((p, q) => p - q)
          row.median = errs.length ? +errs[errs.length >> 1].toExponential(2) : null
          row.uncovered = +(uncovered / Math.max(1, ground)).toFixed(4)
        }
        rows.push(row)
        if (rows.length >= n) {
          clearTimeout(timer)
          resolve()
        }
      }
    })
  } finally {
    ui._drawFrame = draw
    ui._keepAboveGround = keep
    window.c.time.isPaused = true
  }
  // The first frames start from a still view.
  const moving = rows.slice(2)
  const mean = (xs) => +(xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length)).toFixed(4)
  return {deg, fwd, overscan: L.guests.overscan(), frames: moving.length,
    fresh: moving.filter((r) => r.fresh).length,
    medianError: {
      fresh: mean(moving.filter((r) => r.fresh).map((r) => r.median)),
      rerun: mean(moving.filter((r) => !r.fresh).map((r) => r.median)),
    },
    uncovered: {mean: mean(moving.map((r) => r.uncovered)), max: Math.max(...moving.map((r) => r.uncovered))},
    stats: L.guestStats()[0] ?? null, rows: moving}
}


/**
 * In the page: the zoom run (the header).  The camera dollied straight in
 * or out from where it is, its height times `rate` a frame, through the
 * app's own wheel path (ThreeUi._applyAsymptoticZoom: the step's factor on
 * the height, and the near plane), to each height of `topM` in turn, and
 * back at the same rate to where it started, then `hold` frames still.
 * Per frame: the height, which
 * guest frame it showed (new or re-run), its age in frames and the height it
 * was drawn for, how it was composed (GuestPages._correction's kinds), and
 * how far Cesium's ground in the composed frame is from the ellipsoid's at
 * this frame's camera, which is where celestiary draws its clouds and
 * atmosphere: by Cesium's exact depth where the frame has it (one frustum),
 * and for every frame by its coverage (_cesiumRT's alpha against the
 * ellipsoid's), the share of the frame where they disagree, and the limb's
 * offset in pixels, column by column; and the hole: the shown frame's near
 * plane (from its frame-end's projection), the ellipsoid's nearest ground
 * along this camera's axis, the share of the ground nearer than that near
 * plane (which log depth discards in a frame corrected to this camera) and
 * the share of that with no ground in Cesium's frame.
 *
 * @param {{topM: Array<number>, rate: number, clock: string, postEvery: number, hold: number,
 *   wait: (number|string)}} args
 * @returns {Promise<object>}
 */
async function zoomRun({topM, rate, clock, postEvery, hold, wait}) {
  const {L, body, draw, readDepth} = window.lateKit
  const {ui} = window.c
  const cam = ui.camera
  window.c.time.isPaused = clock !== 'run'
  window.c.shared.targets.tween = null
  // The app's waits (CesiumLayers GUEST_WAIT_MS, GUEST_WAIT_UNCORRECTED_MS)
  // for 'default'; otherwise one wait for both, 0 never waiting.
  L.guestWaitMs = wait === 'default' ? 30 : wait
  L.guestWaitUncorrectedMs = wait === 'default' ? 100 : wait
  const radii = [6378137, 6378137, 6356752.314245179]
  const inv = radii.map((q) => 1 / (q * q))
  // Where each pixel's ray meets the ellipsoid, along the view axis, from
  // Cesium's camera for this frame's camera; NaN for none.
  const ellipsoid = (w, h) => {
    const {p, r, u, d} = L._ecefCamera('earth', body.node)
    const sy = Math.tan(cam.fov * Math.PI / 360)
    const sx = sy * w / h
    const out = new Float64Array(w * h)
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const vx = (((2 * (i + 0.5)) / w) - 1) * sx
        const vy = (((2 * (j + 0.5)) / h) - 1) * sy
        let [A, B, C] = [0, 0, -1]
        for (let k = 0; k < 3; k++) {
          const dk = (r[k] * vx) + (u[k] * vy) + d[k]
          A += dk * dk * inv[k]
          B += 2 * p[k] * dk * inv[k]
          C += p[k] * p[k] * inv[k]
        }
        const disc = (B * B) - (4 * A * C)
        const t = (-B - Math.sqrt(disc)) / (2 * A)
        out[(j * w) + i] = disc < 0 || !(t > 0) ? NaN : t
      }
    }
    return out
  }
  const readAlpha = () => {
    const rt = L._cesiumRT
    const gl = ui.renderer.getContext()
    ui.renderer.resetState()
    gl.bindFramebuffer(gl.FRAMEBUFFER, ui.renderer.properties.get(rt).__webglFramebuffer)
    const c = new Uint8Array(rt.width * rt.height * 4)
    gl.readPixels(0, 0, rt.width, rt.height, gl.RGBA, gl.UNSIGNED_BYTE, c)
    ui.renderer.resetState()
    return {c, w: rt.width, h: rt.height}
  }
  // The height, from the eye's length over the ground's radius at the start.
  const eye = new cam.position.constructor()
  const distOf = () => eye.subVectors(cam.position, ui.controls.target).length()
  const startH = body.heightM
  const groundR = distOf() - startH
  const heightOf = () => distOf() - groundR
  // To each of the heights in turn (out, or in under the last), then back
  // to the start, within a step of it.
  const legs = []
  let from = startH
  for (const to of topM) {
    legs.push(to > from ? ['up', (h) => h >= to] : ['down', (h) => h <= to])
    from = to
  }
  legs.push(startH > from ? ['up', (h) => h >= startH / rate] : ['down', (h) => h <= startH * rate])
  let leg = 0
  let phase = legs[0][0]
  let still = 0
  const keep = ui._keepAboveGround.bind(ui)
  ui._keepAboveGround = () => {
    const h = heightOf()
    if (phase !== 'hold' && legs[leg][1](h)) {
      leg++
      phase = legs[leg]?.[0] ?? 'hold'
    }
    if (phase !== 'hold') {
      // A wheel step: the distance scaled, then remapped onto the height.
      const before = distOf()
      eye.setLength(before * (phase === 'up' ? rate : 1 / rate))
      cam.position.copy(ui.controls.target).add(eye)
      ui._applyAsymptoticZoom(before)
    } else {
      still++
    }
    cam.updateMatrixWorld()
    keep()
  }
  // Each view's frame and height when posted; ?postEvery holds views back,
  // so the guest's frames are as many frames old as on a slower host.
  const posted = new Map()
  let k = 0
  let lastPost = -Infinity
  const postViews = L.guests.postViews.bind(L.guests)
  L.guests.postViews = (drawn) => {
    if (k - lastPost < postEvery && body.waiting === null) {
      L.guests._tick++
      return
    }
    const was = body.posted
    postViews(drawn)
    if (body.posted !== was) {
      posted.set(body.posted, {k, h: body.heightM})
      lastPost = k
    }
  }
  // How each replayed frame was composed.
  const correction = L.guests._correction.bind(L.guests)
  let kinds = []
  L.guests._correction = (netgl, b, viewId, end) => {
    const n = [b.corrected ?? 0, b.uncorrectable ?? 0, b.refused ?? 0]
    const out = correction(netgl, b, viewId, end)
    const kind = (b.corrected ?? 0) > n[0] ? 'corrected' : (b.uncorrectable ?? 0) > n[1] ? 'uncorrectable' :
      (b.refused ?? 0) > n[2] ? 'refused' : 'onTime'
    // The near plane the frame was drawn with, from its projection
    // (column-major: p10 = -(f+n)/(f-n), p14 = -2fn/(f-n)).
    const p = end.projectionMatrix
    const near = p ? p[14] / (p[10] - 1) : null
    kinds.push({viewId, kind, rescaled: Boolean(out) && kind !== 'corrected', frusta: end.viewMatrix ? 1 : 'several',
      near, lights: end.part === 'emission' || end.part === 'lights'})
    return out
  }
  const rows = []
  let shown = null
  let last = null
  // The near plane of the frame shown (a re-run's is the last drained's).
  let lastNear = null
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no frames')), 900000)
      ui._drawFrame = () => {
        kinds = []
        draw()
        const drained = body.receiver.drainedViews.slice()
        const key = drained.join(',')
        const fresh = drained.length > 0 && key !== last
        last = key
        if (drained.length) {
          shown = drained.at(-1)
        }
        const at = posted.get(shown)
        const h = heightOf()
        const kind = kinds.filter((x) => !x.lights).at(-1) ?? kinds.at(-1) ?? null
        if (kind?.near !== undefined) {
          lastNear = kind.near
        }
        const row = {k, phase, h: Math.round(h), fresh, view: shown, age: at ? k - at.k : null,
          drawnH: at ? Math.round(at.h) : null, kind: kind?.kind ?? null, rescaled: kind?.rescaled ?? null,
          frusta: kind?.frusta ?? null, near: lastNear === null ? null : Math.round(lastNear)}
        const a = readAlpha()
        const want = ellipsoid(a.w, a.h)
        const depth = readDepth()
        if (depth && depth.w === a.w && depth.h === a.h) {
          const errs = []
          for (let i = 0; i < want.length; i++) {
            if (!Number.isNaN(want[i]) && !Number.isNaN(depth.d[i])) {
              errs.push(Math.abs(depth.d[i] - want[i]) / want[i])
            }
          }
          errs.sort((p, q) => p - q)
          row.depthErr = errs.length ? +errs[errs.length >> 1].toExponential(2) : null
        }
        // Coverage: Cesium's ground (alpha) against the ellipsoid's.
        let ground = 0
        let uncovered = 0
        let over = 0
        // The hole: the ground nearer the camera (along its axis) than the
        // shown frame's near plane, which log depth discards
        // (czm_writeLogDepth: the corrected w against the frame's near).
        let nearest = Infinity
        let inside = 0
        let holeIn = 0
        const limb = []
        // Where the uncovered ground is: ten bands, the frame's bottom first.
        const bands = new Array(10).fill(0)
        for (let x = 0; x < a.w; x++) {
          let nWant = 0
          let nHave = 0
          for (let y = 0; y < a.h; y++) {
            const i = (y * a.w) + x
            const isWant = !Number.isNaN(want[i])
            const isHave = a.c[(i * 4) + 3] > 0
            nWant += isWant ? 1 : 0
            nHave += isHave ? 1 : 0
            ground += isWant ? 1 : 0
            uncovered += isWant && !isHave ? 1 : 0
            if (isWant) {
              nearest = Math.min(nearest, want[i])
              if (lastNear !== null && want[i] < lastNear) {
                inside++
                holeIn += isHave ? 0 : 1
              }
            }
            bands[Math.floor(y * 10 / a.h)] += isWant && !isHave ? 1 : 0
            over += isHave && !isWant ? 1 : 0
          }
          if (nWant > 2 && nWant < a.h - 2) {
            limb.push(Math.abs(nHave - nWant))
          }
        }
        limb.sort((p, q) => p - q)
        row.uncovered = +(uncovered / Math.max(1, ground)).toFixed(4)
        row.nearestGround = Number.isFinite(nearest) ? Math.round(nearest) : null
        // The ground under the shown frame's near: its share of the ground,
        // the share of it uncovered, and the uncovered ground outside it.
        row.underNear = +(inside / Math.max(1, ground)).toFixed(4)
        row.holeIn = inside ? +(holeIn / inside).toFixed(3) : null
        row.uncOutside = +((uncovered - holeIn) / Math.max(1, ground)).toFixed(4)
        row.over = +(over / (a.w * a.h)).toFixed(4)
        row.limbPx = limb.length ? limb[limb.length >> 1] : null
        row.uncBands = bands.map((n) => +(n / Math.max(1, ground)).toFixed(3))
        rows.push(row)
        k++
        if (still >= hold) {
          clearTimeout(timer)
          resolve()
        }
      }
    })
  } finally {
    ui._drawFrame = draw
    ui._keepAboveGround = keep
    L.guests.postViews = postViews
    L.guests._correction = correction
    window.c.time.isPaused = true
  }
  return {topM, rate, clock, postEvery, wait, overscan: L.guests.overscan(), startH, rows,
    stats: L.guestStats()[0] ?? null}
}


/**
 * The zoom run's rows summed up: by how each frame was composed, and by
 * height.  A frame's misalignment is its limb's offset (px) where a limb is
 * in view, and the share of the frame where Cesium's ground and the
 * ellipsoid's disagree.
 *
 * @param {Array<object>} rows
 * @returns {object}
 */
function summarizeZoom(rows) {
  const stat = (xs) => {
    const v = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q)
    return v.length ? {n: v.length, median: v[v.length >> 1], p90: v[Math.floor(v.length * 0.9)], max: v.at(-1)} : null
  }
  const group = (pick) => {
    const out = {}
    for (const r of rows) {
      const key = pick(r)
      out[key] ??= []
      out[key].push(r)
    }
    return Object.fromEntries(Object.entries(out).map(([key, rs]) => [key, {
      frames: rs.length, age: stat(rs.map((r) => r.age)),
      ratio: stat(rs.map((r) => (r.drawnH ? Math.max(r.h / r.drawnH, r.drawnH / r.h) : null))),
      limbPx: stat(rs.map((r) => r.limbPx)), mismatch: stat(rs.map((r) => r.uncovered + r.over)),
      depthErr: stat(rs.map((r) => r.depthErr)),
    }]))
  }
  const band = (h) => (h < 1e4 ? '<10km' : h < 1e5 ? '10-100km' : '>100km')
  const under = rows.filter((r) => r.underNear > 0)
  return {
    // The hole: frames with ground nearer than the shown frame's near plane,
    // and how much of it was gone.
    hole: {frames: under.length, holes: rows.filter((r) => (r.holeIn ?? 0) > 0).length,
      underNear: stat(under.map((r) => r.underNear)), holeIn: stat(under.map((r) => r.holeIn)),
      nearOverDrawn: stat(rows.filter((r) => r.fresh && r.near && r.drawnH).map((r) => +(r.near / r.drawnH).toFixed(3)))},
    byKind: group((r) => `${r.kind ?? 'none'}${r.rescaled ? '+rescaled' : ''}${r.fresh ? '' : ' (re-run)'}`),
    byHeight: group((r) => band(r.h)),
    frustaByHeight: group((r) => `${band(r.h)} ${r.frusta ?? 'none'}`),
  }
}


/** Open the view on the guest page, settle, measure, report. */
async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const root = path.resolve(opts.docs)
  if (!fs.existsSync(path.join(root, 'cesium-guest.html'))) {
    throw new Error(`no cesium-guest.html in ${root}: run \`CESIUM_ION_TOKEN= yarn build\` first`)
  }
  const app = await serve(root)
  const guestServer = await serve(root)
  const browser = await chromium.launch({args: CHROMIUM_ARGS, ...(opts.chromium ? {executablePath: opts.chromium} : {})})
  try {
    const [width, height] = opts.viewport
    const page = await browser.newPage({viewport: {width, height}})
    const errors = []
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text().slice(0, 300)))
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
    await page.route(BLOCKED, (route) => route.abort())
    const guest = `http://localhost:${guestServer.port}/cesium-guest.html`
    const params = new URLSearchParams({cesium: 'iframe', cesiumGuest: guest, cesiumWait: '60000'})
    if (opts.overscan) {
      params.set('cesiumOverscan', String(opts.overscan))
    }
    if (opts.near !== null) {
      params.set('cesiumNear', String(opts.near))
    }
    await page.goto(`http://127.0.0.1:${app.port}/?${params}${VIEWS[opts.view]}`)
    await page.waitForFunction(() => window.c?.ui?.layers, null, {timeout: 600000})
    await page.evaluate((fine) => {
      const L = window.c.ui.layers
      L.fadeOf = () => 1
      if (fine !== 1) {
        const viewOf = L._viewOf.bind(L)
        L._viewOf = (name, node) => {
          const view = viewOf(name, node)
          view.detail *= fine
          return view
        }
      }
    }, opts.fine)
    // Earth's layer shown with its tiles in; low down the layer can stay
    // warming on SwiftShader, so it's drawn regardless (AGENTS.md).
    const deadline = Date.now() + 600000
    for (;;) {
      const st = await page.evaluate(() => {
        const b = window.c.ui.layers.bodies.earth
        if (b?.status === 'ready' && b.frames > 0) {
          b.shown = true
        }
        return {ready: window.c.ui.layers.active.some((a) => a.name === 'earth') && b.tilesLoaded === true, status: b?.status}
      })
      if (st.ready || st.status === 'error' || Date.now() > deadline) {
        break
      }
      await page.waitForTimeout(2000)
    }
    // The permalink's instant, to the minute, and still; then the tiles
    // settled and frozen.
    await page.evaluate(() => {
      const jd = window.c.time.simTimeJulianDay()
      window.c.time.setTime(((Math.round(jd * 1440) / 1440) - 2440587.5) * 864e5)
      window.c.time.isPaused = true
      window.c.shared.targets.tween = null
    })
    await page.waitForTimeout(15000)
    const guestFrame = page.frames().find((f) => f.url().startsWith(guest))
    await guestFrame.evaluate(() => {
      window.cesiumGuest.body.Cesium.RequestScheduler.maximumRequests = 0
    })
    await page.waitForTimeout(8000)
    await page.evaluate(installKit)
    const report = {view: opts.view, viewport: opts.viewport, fine: opts.fine}
    if (opts.moveList.length) {
      report.held = await page.evaluate(heldMoves, opts.moveList)
    }
    if (opts.live) {
      // Streaming again, as live.
      await guestFrame.evaluate(() => {
        window.cesiumGuest.body.Cesium.RequestScheduler.maximumRequests = 50
      })
      report.live = await page.evaluate(liveRun, {deg: opts.live, fwd: opts.liveFwd, n: opts.frames + 2})
    }
    if (opts.zoom) {
      // Streaming, as live; the guest's frusta noted by its camera's height.
      await guestFrame.evaluate((unbounded) => {
        const scene = window.cesiumGuest.body.widget.scene
        if (unbounded) {
          // Something drawn with no bounds: Cesium's frusta then span its
          // near to its camera's far plane (the M2's, by its counts).
          const {Cesium} = window.cesiumGuest.body
          scene.externalRenderers.add(new Cesium.ExternalRenderer({render: () => null}))
        }
        window.cesiumGuest.body.Cesium.RequestScheduler.maximumRequests = 50
        window.zoomFrusta = []
        scene.postRender.addEventListener(() => {
          const list = scene.frustumCommandsList ?? []
          window.zoomFrusta.push({h: scene.camera.positionCartographic.height,
            frusta: list.map((f) => [+f.near.toPrecision(3), +f.far.toPrecision(3)]),
            log: scene.logarithmicDepthBuffer, near: scene.camera.frustum.near, far: scene.camera.frustum.far})
        })
      }, opts.unbounded)
      report.zoom = await page.evaluate(zoomRun, {topM: opts.zoom, rate: opts.zoomRate, clock: opts.clock,
        postEvery: opts.postEvery, hold: opts.hold, wait: opts.wait})
      report.zoom.summary = summarizeZoom(report.zoom.rows)
      const frusta = await guestFrame.evaluate(() => window.zoomFrusta)
      // The guest's frusta by height: how many, and the first one's near.
      const bins = {}
      for (const f of frusta) {
        const key = f.h < 1e3 ? '<1km' : f.h < 1e4 ? '1-10km' : f.h < 1e5 ? '10-100km' : '>100km'
        bins[key] ??= {frames: 0, several: 0, maxFrusta: 0, nearest: Infinity, farthest: 0}
        const b = bins[key]
        b.frames++
        b.several += f.frusta.length > 1 ? 1 : 0
        b.maxFrusta = Math.max(b.maxFrusta, f.frusta.length)
        b.nearest = Math.min(b.nearest, f.frusta[0]?.[0] ?? Infinity)
        b.farthest = Math.max(b.farthest, f.frusta.at(-1)?.[1] ?? 0)
      }
      report.zoom.guestFrusta = {bins, log: frusta[0]?.log, cameraNear: frusta[0]?.near,
        samples: frusta.filter((_, i) => i % 4 === 0).map((f) => [Math.round(f.h), f.frusta])}
    }
    report.errors = errors.slice(0, 10)
    const fails = []
    for (const m of report.held?.moves ?? []) {
      if (!(m.corrected.median <= HELD_LIMIT)) {
        fails.push(`${m.move}: corrected median error ${m.corrected.median}`)
      }
      if (!(m.corrected.median < m.uncorrected.median)) {
        fails.push(`${m.move}: corrected (${m.corrected.median}) not nearer than as it came (${m.uncorrected.median})`)
      }
    }
    for (const r of report.live?.rows ?? []) {
      if (r.median > LIVE_LIMIT) {
        fails.push(`a live frame's median error ${r.median}`)
        break
      }
    }
    const zoomStale = (report.zoom?.rows ?? []).filter((r) => r.kind === 'refused' || r.kind === 'uncorrectable')
    if (zoomStale.length > ZOOM_STALE_SHARE * (report.zoom?.rows.length ?? 0)) {
      fails.push(`${zoomStale.length} of ${report.zoom.rows.length} zoom frames drawn where they had been`)
    }
    const holes = (report.zoom?.rows ?? []).filter((r) => r.underNear * (r.holeIn ?? 0) > ZOOM_HOLE_SHARE)
    if (holes.length) {
      fails.push(`${holes.length} zoom frames lost their ground nearer than their near plane`)
    }
    const rows = report.live?.rows.map((r) => `${r.fresh ? 'new' : 're'} ${r.median} ${r.uncovered}`)
    const zoomRows = report.zoom?.rows.map((r) => [r.k, r.phase, r.h, r.fresh ? 'new' : 're', `age ${r.age}`,
      `drawn ${r.drawnH}`, r.kind, r.rescaled ? 'rescaled' : '', r.frusta, `depth ${r.depthErr ?? '-'}`,
      `limb ${r.limbPx ?? '-'}px`, `unc ${r.uncovered}`, `over ${r.over}`,
      `near ${r.near ?? '-'} nearest ${r.nearestGround ?? '-'} underNear ${r.underNear} holeIn ${r.holeIn ?? '-'}`,
      r.uncovered > 0.01 ? `bands ${r.uncBands.join('/')}` : ''].join(' '))
    const summary = {...report, live: report.live && {...report.live, rows},
      zoom: report.zoom && {...report.zoom, rows: zoomRows}}
    console.log(JSON.stringify(summary, null, 1))
    if (opts.out) {
      fs.writeFileSync(opts.out, JSON.stringify(report, null, 1))
    }
    console.log(fails.length ? `FAIL: ${fails.join('; ')}` : 'PASS')
    process.exitCode = fails.length ? 1 : 0
  } finally {
    await browser.close()
    app.close()
    guestServer.close()
  }
}


main().catch((err) => {
  console.error(err.message ?? err)
  process.exit(2)
})
