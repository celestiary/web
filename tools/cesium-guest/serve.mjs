import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'


/**
 * What the Cesium guest page's checks share (check.mjs, late.mjs): a static
 * server with CORS open, the browser's flags and the hosts refused.
 */

export const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary',
}
export const CHROMIUM_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
// The machine's Chromium in a cloud session, which the repo's Playwright
// doesn't know by version: taken when it's there.
export const MACHINE_CHROMIUM = '/opt/pw-browsers/chromium'
// Analytics, GIBS and ion: refused (no ion session spent).
export const BLOCKED = /googletagmanager|gibs\.earthdata\.nasa\.gov|api\.cesium\.com|assets\.ion\.cesium\.com/


/**
 * @param {string} root
 * @param {object} [options]
 * @param {boolean} [options.fallback] Answer a missing file with index.html
 *   (the app's routes), else 404 (slop-newyork's: its index.html is the app)
 * @param {object} [options.mounts] Path prefixes served from other
 *   directories ({'/example-host/': dir}); a prefix's directory URL serves
 *   its index.html
 * @returns {Promise<{port: number, close: Function}>} A static server with CORS open
 */
export async function serve(root, {fallback = true, mounts = {}} = {}) {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const mount = Object.keys(mounts).find((prefix) => pathname.startsWith(prefix))
    const base = mount ? mounts[mount] : root
    const rest = mount ? pathname.slice(mount.length) || 'index.html' : pathname
    const requested = path.join(base, rest.endsWith('/') ? `${rest}index.html` : rest)
    const found = requested.startsWith(base) && fs.existsSync(requested) && fs.statSync(requested).isFile()
    if (!found && !fallback) {
      res.writeHead(404, {'access-control-allow-origin': '*'})
      res.end()
      return
    }
    const file = found ? requested : path.join(root, 'index.html')
    res.writeHead(200, {'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'access-control-allow-origin': '*'})
    fs.createReadStream(file).pipe(res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {port: server.address().port, close: () => server.close()}
}
