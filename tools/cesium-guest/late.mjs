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
 *                               [--fine f] [--overscan k] [--viewport WxH]
 *                               [--out file.json] [--docs dir] [--chromium path]
 *
 * Moves: `yaw:deg`, `pitch:deg`, `fwd:m`, `right:m`, `up:m` (camera axes),
 * `yawfwd:deg:m`.  It exits non-zero if a corrected frame's median error is
 * over 1e-3, or not under the uncorrected one's, or a live frame's over 2e-3
 * (the ellipsoid's tessellation leaves ~5e-4).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url))
const VIEWS = {
  // The maintainer's M2 view over Australia (design/CesiumGuest.md).
  'earth-377m': '#sun/earth@-26.3439,133.7373,377m;t=9830.730137jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF',
  'earth-3km': '#sun/earth@-26.3439,133.7373,3km;t=9830.730137jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF',
  'earth-12km': '#sun/earth@25,-88,12km;t=2066.4167jd;cq=-0.3707,-0.4287,-0.0058,0.8239;fov=45deg;s=alpoU',
}
const DEFAULT_MOVES = 'yaw:2,yaw:5,yaw:10,fwd:50,fwd:200,fwd:1000,right:200,up:100,yawfwd:3:500'
const HELD_LIMIT = 1e-3
const LIVE_LIMIT = 2e-3


/**
 * @param {Array<string>} argv
 * @returns {object}
 */
function parseArgs(argv) {
  const opts = {view: 'earth-377m', moves: DEFAULT_MOVES, live: 0, liveFwd: 0, frames: 20, fine: 1, overscan: null,
    viewport: [480, 300], out: null, docs: path.join(HERE, '..', '..', 'docs'),
    chromium: fs.existsSync(MACHINE_CHROMIUM) ? MACHINE_CHROMIUM : null}
  const keys = {'--view': 'view', '--moves': 'moves', '--out': 'out', '--docs': 'docs', '--chromium': 'chromium'}
  const numbers = {'--live': 'live', '--live-fwd': 'liveFwd', '--frames': 'frames', '--fine': 'fine', '--overscan': 'overscan'}
  for (let i = 0; i < argv.length; i += 2) {
    const [key, value] = [argv[i], argv[i + 1]]
    if (keys[key]) {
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
  opts.moveList = opts.moves ? opts.moves.split(',').map(parseMove) : []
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
    const rows = report.live?.rows.map((r) => `${r.fresh ? 'new' : 're'} ${r.median} ${r.uncovered}`)
    const summary = {...report, live: report.live && {...report.live, rows}}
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
