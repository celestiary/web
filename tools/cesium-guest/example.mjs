#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import * as esbuild from 'esbuild'
import {BLOCKED, CHROMIUM_ARGS, MACHINE_CHROMIUM, serve} from './serve.mjs'


/**
 * The Cesium guest's example host (examples/cesium-guest-host/;
 * design/CesiumGuestAPI.md): a standalone three.js page that hosts the guest
 * page from another origin.
 *
 *   --build <dir>  writes the example, deployable, into dir: its files, and
 *                  portal-netgl's `core` entry bundled into vendor/ (its dist's
 *                  imports have no extensions, so a browser can't load it as
 *                  it is).  .github/workflows/cesium-guest.yml deploys it
 *                  beside the guest.
 *
 * Without --build, the check: it builds the example into a temporary
 * directory, serves docs/ as the guest on localhost and the example on
 * 127.0.0.1 (with docs/ there too, as celestiary's data: the Blue Marble),
 * two sites as `yarn cesium-guest-check` does, answers three's jsDelivr URLs
 * from node_modules, and for each mode (canvas, pass) waits for the guest's
 * frames and its tiles, then reads a frame with and without the guest's and
 * counts the pixels it changed (Earth), orbits the camera and counts the
 * frames and the corrected re-runs.  It exits non-zero if Earth isn't drawn,
 * no credits came, or a frame was out of place.
 *
 * Needs a build in docs/ (`CESIUM_ION_TOKEN= yarn build`).  ion, GIBS and
 * analytics are refused.
 *
 * Usage: yarn cesium-guest-example [--mode canvas|pass|both] [--viewport WxH]
 *                                  [--out dir] [--docs dir] [--chromium path]
 *        yarn cesium-guest-example --build <dir>
 */

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..', '..')
const EXAMPLE = path.join(ROOT, 'examples', 'cesium-guest-host')
const NETGL_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', '@pablo-mayrgundter', 'portal-netgl',
    'package.json'), 'utf8')).version
const THREE_DIR = path.join(ROOT, 'node_modules', 'three')
const THREE_CDN = /^https:\/\/cdn\.jsdelivr\.net\/npm\/three@([0-9.]+)\/(.*)$/


/**
 * Write the example, ready to serve, into `dir`.
 *
 * @param {string} dir
 */
export async function buildExample(dir) {
  fs.mkdirSync(path.join(dir, 'vendor'), {recursive: true})
  for (const file of fs.readdirSync(EXAMPLE)) {
    if (!file.endsWith('.test.js')) {
      fs.copyFileSync(path.join(EXAMPLE, file), path.join(dir, file))
    }
  }
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  const vendored = `./vendor/portal-netgl-core-${NETGL_VERSION}.js`
  if (!html.includes(vendored)) {
    throw new Error(`examples/cesium-guest-host/index.html should map portal-netgl to ${vendored} (node_modules' version)`)
  }
  await esbuild.build({
    entryPoints: ['@pablo-mayrgundter/portal-netgl/core'],
    absWorkingDir: ROOT,
    bundle: true,
    format: 'esm',
    minify: true,
    platform: 'browser',
    target: ['es2021'],
    outfile: path.join(dir, vendored),
    logLevel: 'warning',
    banner: {js: `/* @pablo-mayrgundter/portal-netgl ${NETGL_VERSION} (core), MIT: https://github.com/pablo-mayrgundter/portal */`},
  })
}


/**
 * @param {Array<string>} argv
 * @returns {object}
 */
function parseArgs(argv) {
  const opts = {modes: ['canvas', 'pass'], viewport: [480, 300], out: null, build: null,
    docs: path.join(ROOT, 'docs'), chromium: fs.existsSync(MACHINE_CHROMIUM) ? MACHINE_CHROMIUM : null}
  for (let i = 0; i < argv.length; i += 2) {
    const [key, value] = [argv[i], argv[i + 1]]
    if (key === '--mode') {
      opts.modes = value === 'both' ? ['canvas', 'pass'] : [value]
    } else if (key === '--viewport') {
      opts.viewport = value.split('x').map(Number)
    } else if (key === '--out') {
      opts.out = value
    } else if (key === '--docs') {
      opts.docs = path.resolve(value)
    } else if (key === '--build') {
      opts.build = value
    } else if (key === '--chromium') {
      opts.chromium = value
    } else {
      throw new Error(`unknown option ${key}`)
    }
  }
  return opts
}


/**
 * Answer a request for three on jsDelivr with node_modules' copy, if it's
 * that version.
 *
 * @param {object} route Playwright's
 */
async function serveThree(route) {
  const [, version, file] = route.request().url().match(THREE_CDN)
  const installed = JSON.parse(fs.readFileSync(path.join(THREE_DIR, 'package.json'), 'utf8')).version
  const local = path.join(THREE_DIR, file)
  if (version !== installed || !local.startsWith(THREE_DIR) || !fs.existsSync(local)) {
    console.error(`  three ${version}/${file} isn't in node_modules (${installed})`)
    await route.fulfill({status: 404})
    return
  }
  await route.fulfill({body: fs.readFileSync(local),
    headers: {'content-type': 'text/javascript', 'access-control-allow-origin': '*'}})
}


/**
 * In the page: decode a PNG data URL into its pixels.
 *
 * @param {string} url
 * @returns {Promise<{width: number, height: number, rgba: Array<number>}>}
 */
async function pixelsOf(url) {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = Object.assign(document.createElement('canvas'), {width: img.width, height: img.height})
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  return {width: img.width, height: img.height, rgba: Array.from(ctx.getImageData(0, 0, img.width, img.height).data)}
}


/**
 * One mode of the example.
 *
 * @param {object} browser
 * @param {object} opts
 * @param {string} mode
 * @param {{guest: number, host: number}} ports
 * @returns {Promise<object>}
 */
async function runMode(browser, opts, mode, ports) {
  const [width, height] = opts.viewport
  const page = await browser.newPage({viewport: {width, height}})
  const errors = []
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) &&
    errors.push(m.text().slice(0, 300)))
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  await page.route(BLOCKED, (route) => route.abort())
  await page.route(THREE_CDN, (route) => serveThree(route))
  const params = new URLSearchParams({
    mode,
    guest: `http://localhost:${ports.guest}/cesium-guest.html`,
    data: `http://127.0.0.1:${ports.host}/`,
    // The camera's half of Earth in daylight.
    time: '2026-03-20T09:00:00Z',
  })
  const started = Date.now()
  await page.goto(`http://127.0.0.1:${ports.host}/example-host/?${params}`)
  await page.waitForFunction(() => window.exampleHost, null, {timeout: 60000})
  const state = () => page.evaluate(() => {
    const {host, paints} = window.exampleHost
    return {frames: host.stats.frames, posted: host.stats.posted, paints, tilesLoaded: host.status?.tilesLoaded ?? null,
      guest: host.status?.guest ?? null, credits: host.credits.length, wire: host.receiver.wire.version,
      port: host.receiver.wire.port, depth: Boolean(host.depth())}
  })
  let st = await state()
  for (let n = 1; !(st.tilesLoaded && st.credits > 0) && Date.now() - started < 600000; n++) {
    await page.waitForTimeout(1000)
    st = await state()
    if (n % 30 === 0) {
      console.error(`  ${mode}, ${n} s: ${JSON.stringify(st)}`)
    }
  }
  const loadedS = Math.round((Date.now() - started) / 1000)
  // Let the settling frames run out (the module asks for frames for 2 s
  // after the tiles are in), so the frames read are the last one's.
  await page.waitForTimeout(3000)
  const settled = await state()
  // A still camera with its tiles in asks for nothing more.
  await page.waitForTimeout(2000)
  const idlePosts = (await state()).posted - settled.posted
  const read = async (guest) => page.evaluate(pixelsOf, await page.evaluate((g) =>
    window.exampleHost.paintAndRead({guest: g}), guest))
  const withGuest = await read(true)
  // The view matrix this host computes for its camera against the one Cesium
  // drew the frame with (its frame-end): a late frame is corrected from one
  // to the other, so they must agree for a frame on time.
  const viewError = await page.evaluate(() => {
    const {host, ecefViewMatrix} = window.exampleHost
    const mine = ecefViewMatrix(host.view)
    const cesium = host.lastFrame?.viewMatrix
    return cesium ? Math.max(...mine.map((x, i) => Math.abs(x - cesium[i]) / (i >= 12 ? 1e7 : 1))) : null
  })
  const without = await read(false)
  const again = await read(true)
  const n = width * height
  let changed = 0
  let differs = 0
  let centre = null
  for (let i = 0; i < n; i++) {
    const at = i * 4
    const d = Math.max(...[0, 1, 2].map((c) => Math.abs(withGuest.rgba[at + c] - without.rgba[at + c])))
    if (d > 8) {
      changed++
    }
    if (Math.max(...[0, 1, 2].map((c) => Math.abs(withGuest.rgba[at + c] - again.rgba[at + c]))) > 1) {
      differs++
    }
  }
  // Earth's centre on screen: the camera looks at it.
  const at = ((Math.floor(height / 2) * width) + Math.floor(width / 2)) * 4
  centre = withGuest.rgba.slice(at, at + 3)
  if (opts.out) {
    fs.mkdirSync(opts.out, {recursive: true})
    const png = await page.evaluate(() => window.exampleHost.paintAndRead({guest: true}))
    fs.writeFileSync(path.join(opts.out, `example-${mode}.png`), Buffer.from(png.split(',')[1], 'base64'))
  }
  // Orbit the camera, a little each animation frame, painting on demand
  // (OrbitControls' change), for a few seconds: frames come in, and the
  // paints between them re-run the last frame corrected to the camera.
  const before = await page.evaluate(() => ({...window.exampleHost.host.stats}))
  const motion = await page.evaluate(async () => {
    const {camera, controls, host} = window.exampleHost
    const t0 = performance.now()
    while (performance.now() - t0 < 8000) {
      const p = camera.position
      const a = 0.004
      camera.position.set((p.x * Math.cos(a)) - (p.z * Math.sin(a)), p.y, (p.x * Math.sin(a)) + (p.z * Math.cos(a)))
      controls.update()
      await new Promise(requestAnimationFrame)
    }
    return {...host.stats}
  })
  await page.close()
  return {
    mode, loadedS, ...settled, idlePosts,
    viewError, earthPixels: changed, earthShare: +(changed / n).toFixed(3), centre, repaintDiffers: differs,
    motion: Object.fromEntries(Object.keys(motion).map((k) => [k, motion[k] - before[k]])),
    errors,
  }
}


/** Build, or run the check. */
async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.build) {
    await buildExample(path.resolve(opts.build))
    console.log(`the example host, with portal-netgl ${NETGL_VERSION} bundled, in ${opts.build}`)
    return
  }
  if (!fs.existsSync(path.join(opts.docs, 'cesium-guest.html'))) {
    throw new Error(`no build in ${opts.docs}: run CESIUM_ION_TOKEN= yarn build first`)
  }
  const built = fs.mkdtempSync(path.join(os.tmpdir(), 'cesium-guest-example-'))
  await buildExample(built)
  const guest = await serve(opts.docs)
  const host = await serve(opts.docs, {mounts: {'/example-host/': built}})
  // Only the check needs a browser: --build runs in CI's deploy too.
  const {chromium} = await import('playwright')
  const browser = await chromium.launch({args: CHROMIUM_ARGS, ...(opts.chromium ? {executablePath: opts.chromium} : {})})
  let failed = false
  try {
    for (const mode of opts.modes) {
      const r = await runMode(browser, opts, mode, {guest: guest.port, host: host.port})
      console.log(JSON.stringify(r))
      const problems = []
      if (!(r.frames > 0)) {
        problems.push('no guest frames')
      }
      if (r.earthShare < 0.05) {
        problems.push(`Earth covers ${r.earthShare} of the frame`)
      }
      if (!(r.credits > 0)) {
        problems.push('no credits')
      }
      if (r.idlePosts > 0) {
        problems.push(`${r.idlePosts} views posted with the camera still and the tiles in`)
      }
      if (!(r.viewError < 1e-6)) {
        problems.push(`the camera's view matrix is off Cesium's by ${r.viewError}`)
      }
      if (r.repaintDiffers > 0) {
        problems.push(`a repaint of a still camera moved ${r.repaintDiffers} pixels`)
      }
      if (!(r.motion.frames > 0 && r.motion.corrected > 0)) {
        problems.push('no frames, or none corrected, while the camera moved')
      }
      if (r.errors.length) {
        problems.push(`errors: ${r.errors.join(' | ')}`)
      }
      console.log(`${mode}: ${problems.length ? `FAIL: ${problems.join('; ')}` : 'ok'}`)
      failed ||= problems.length > 0
    }
  } finally {
    await browser.close()
    guest.close()
    host.close()
    fs.rmSync(built, {recursive: true, force: true})
  }
  process.exitCode = failed ? 1 : 0
}


if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
}
