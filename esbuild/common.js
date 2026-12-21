const indexFile = './js/index.jsx'
// Layer mode's page (design/LayerMode.md): celestiary's orbits as a NetGL
// guest in another app's globe.  Built separately (layerConfig), not as a
// second entry here: esbuild's splitting would then cut the code the two
// share into chunks of their own, and the app's first load would fetch
// them as more requests (it did: two more, over the load budget).
const layerFile = './js/layer/layer.js'
const skyFile = './js/sky/sky.js'
// The Cesium guest page (design/CesiumGuest.md): one Cesium body as a NetGL
// guest that celestiary embeds from another origin.  Its own build too.
const cesiumGuestFile = './js/cesium-guest/guest.js'
const buildDir = 'docs'

// satellite.js (SGP4, js/scene/satellites/) also ships WASM propagators,
// loaded by `import('#wasm-...')` from its index, which bundle Node-only
// imports and top-level await.  Only its JavaScript SGP4 is used, so those
// two resolve to a module that throws if ever called.
const satelliteWasmStub = {
  name: 'satellite-wasm-stub',
  setup(build) {
    build.onResolve({filter: /^#wasm-(single|multi)-thread$/}, () => ({path: 'satellite-wasm-stub', namespace: 'satellite-wasm-stub'}))
    build.onLoad({filter: /.*/, namespace: 'satellite-wasm-stub'}, () => ({
      contents: 'export default () => { throw new Error("satellite.js WASM is not bundled") }',
    }))
  },
}

// The build config
const config = {
  entryPoints: [indexFile],
  outdir: buildDir,
  format: 'esm',
  platform: 'browser',
  target: ['es2021', 'chrome63', 'edge79', 'firefox67', 'safari11.1'],
  bundle: true,
  minify: (process.env.MINIFY || 'true') === 'true',
  keepNames: true, // TODOD(pablo): have had breakage without this
  splitting: true,
  metafile: true,
  sourcemap: true,
  logLevel: 'info',
  plugins: [satelliteWasmStub],
  define: {
    // Cesium ion access token for the Cesium layers (CESIUM.md).  Empty =
    // no ion data; Earth falls back to Cesium's bundled offline imagery.
    __CESIUM_ION_TOKEN__: JSON.stringify(process.env.CESIUM_ION_TOKEN ?? ''),
    // Bldrs' ion token, for the Cesium guest page when Bldrs Share hosts it
    // with `tiles=ion` (js/cesium-guest/tiles.js guestTiles).  Only the
    // guest page reads it.  Empty = Share's hosts get no ion.
    __CESIUM_ION_TOKEN_BLDRS__: JSON.stringify(process.env.CESIUM_ION_TOKEN_BLDRS ?? ''),
    // Where large data (textures, stars.dat, public/large/) is fetched from
    // (js/dataUrl.js).  Empty = the page's own origin and path.  PR previews
    // set the production site's URL rather than copy the data.
    __DATA_BASE_URL__: JSON.stringify(process.env.DATA_BASE_URL ?? ''),
    // Development mode: true in `yarn serve`, false in production builds.
    // Used to enable dev-only features like esbuild hot reload (js/index.tsx).
    __DEV__: JSON.stringify(false),
    // More origins that may host layer mode (js/layer/origins.js), comma-
    // separated, beyond its built-in allow-list.
    __LAYER_ORIGINS__: JSON.stringify(process.env.LAYER_ORIGINS ?? ''),
    // More hosts that may embed the Cesium guest, and origins celestiary may
    // load it from (js/cesium-guest/origins.js), comma-separated.
    __CESIUM_GUEST_HOSTS__: JSON.stringify(process.env.CESIUM_GUEST_HOSTS ?? ''),
    __CESIUM_GUEST_ORIGINS__: JSON.stringify(process.env.CESIUM_GUEST_ORIGINS ?? ''),
    // The guest page `?cesium=iframe` loads by default (origins.js
    // DEFAULT_GUEST_PAGE): a PR preview's own, from its workflow.  Empty =
    // main's.
    __CESIUM_GUEST_PAGE__: JSON.stringify(process.env.CESIUM_GUEST_PAGE ?? ''),
  },
}
export default config


/**
 * Layer mode's page, its own build into docs/layer/ (public/layer.html
 * loads layer/layer.js): it shares no chunk with the app, so neither build
 * changes the other's files.
 */
export const layerConfig = {
  ...config,
  entryPoints: [layerFile],
  outdir: `${buildDir}/layer`,
  define: {...config.define},
}


/**
 * The sky guest's own build, into docs/sky/ (public/sky.html loads
 * sky/sky.js; design/SkyGuest.md): the whole app less its chrome, so it
 * shares no chunk with the app's build either.
 */
export const skyConfig = {
  ...config,
  entryPoints: [skyFile],
  outdir: `${buildDir}/sky`,
  define: {...config.define},
}


/**
 * The Cesium guest page's own build, into docs/cesium-guest/
 * (public/cesium-guest.html loads cesium-guest/guest.js).  Cesium's assets
 * are the app's, in docs/cesium/ (cesiumAssets.js), which the guest's
 * deploy copies beside it.
 */
export const cesiumGuestConfig = {
  ...config,
  entryPoints: [cesiumGuestFile],
  outdir: `${buildDir}/cesium-guest`,
  define: {...config.define},
}


/**
 * The worker that builds the volumetric clouds' noise
 * (js/scene/clouds/noiseWorker.js; atmos/clouds.md, "The noise"), into
 * docs/clouds/.  A classic script, as the detail tiles' worker: fetched
 * when Earth's near surface is first built.
 */
export const noiseWorkerConfig = {
  entryPoints: ['./js/scene/clouds/noiseWorker.js'],
  outfile: `${buildDir}/clouds/noise-worker.js`,
  format: 'iife',
  platform: 'browser',
  target: config.target,
  bundle: true,
  minify: config.minify,
  sourcemap: true,
  logLevel: 'info',
}


/**
 * The worker that makes the detail tiles over Earth's Blue Marble
 * (js/scene/cesium/detailWorker.js; CESIUM.md, "Detail over the month's
 * colour"), one script beside Cesium's own workers, in docs/cesium/, which
 * the Cesium guest's deploy copies too.  A classic script, not a module:
 * no splitting, nothing shared with the app's chunks, so the first load is
 * as it was; fetched once the detail is first wanted.
 */
export const detailWorkerConfig = {
  entryPoints: ['./js/scene/cesium/detailWorker.js'],
  outfile: `${buildDir}/cesium/detail-worker.js`,
  format: 'iife',
  platform: 'browser',
  target: config.target,
  bundle: true,
  minify: config.minify,
  sourcemap: true,
  logLevel: 'info',
}
