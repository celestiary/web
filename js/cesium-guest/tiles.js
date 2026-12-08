// Bldrs Share as the guest page's host, and the tiles the guest draws by its
// host (design/CesiumGuest.md, "Other hosts: Bldrs Share"; bldrs-ai/Share#2403).
// Here and not in origins.js: celestiary's first load imports origins.js
// (guestOptions), and none of this belongs in it (esbuild/budget.js).

import {isAllowedOrigin} from '../layer/origins.js'


/**
 * Bldrs Share's exact origins.  Its local development is `localhost:*`,
 * which origins.js already allows.
 */
export const BLDRS_ORIGINS = ['https://bldrs.ai', 'https://www.bldrs.ai']

/**
 * Share's deploy previews, one origin per PR, anchored so a look-alike host
 * doesn't match (as Share's own netlify/functions/_lib/shareOrigin.js).
 */
export const BLDRS_PREVIEW = /^https:\/\/deploy-preview-\d+--bldrs-share(-prod)?\.netlify\.app$/

// OpenStreetMap's raster tiles (the OSMF tile policy: light use, the page's
// Referer, credited; Cesium's provider adds the credit).  Its standard layer
// stops at zoom 19, and answers deeper asks with a 400 that has no CORS header:
// Cesium's provider, with no maximum given, asked for 20 and up, and each
// failed in the console (Share's preview, 162 in one view).
const OSM_TILES = 'https://tile.openstreetmap.org/'
export const OSM_MAX_LEVEL = 19


/**
 * @param {string} origin
 * @returns {boolean} Whether it is one of Bldrs Share's
 */
export function isBldrsHost(origin) {
  return isAllowedOrigin(origin, BLDRS_ORIGINS) || (typeof origin === 'string' && BLDRS_PREVIEW.test(origin))
}


/**
 * The embedding page's origin when it is Bldrs Share's, from what the browser
 * says the parent is (`location.ancestorOrigins[0]`, else the referrer's
 * origin), never from the URL: for a host celestiary's own list
 * (origins.js CESIUM_GUEST_HOSTS) doesn't name.
 *
 * @param {object} loc {referrer, ancestors (location.ancestorOrigins)}
 * @returns {?string}
 */
export function bldrsHostOrigin({referrer = '', ancestors = null}) {
  const candidates = [ancestors?.length ? ancestors[0] : null]
  try {
    candidates.push(referrer ? new URL(referrer).origin : null)
  } catch {
    // Not a URL: no candidate.
  }
  return candidates.find((c) => isBldrsHost(c)) ?? null
}


/**
 * What the guest draws and whose ion token it spends, by its host and its
 * `tiles` parameter.
 *
 * - celestiary's hosts: celestiary's imagery (Earth's Blue Marble by month)
 *   and its token, as before; `tiles=open` takes OpenStreetMap's imagery and
 *   no ion at all.
 * - Bldrs Share's hosts: OpenStreetMap's imagery (Share draws buildings,
 *   not the planet by month), and ion only with `tiles=ion`, on Bldrs' own
 *   token, never celestiary's: Share's users are metered on Bldrs' ion
 *   account (owner, 2026-12-01).  Share picks `tiles` by the user's tier
 *   (open for signed-out users, ion for signed-in).  Under ion's imagery the
 *   base is the month's Blue Marble, not OpenStreetMap's (`imagery: 'ion'`):
 *   Cesium asks every layer for its tiles, covered or not, so an OSM base
 *   under ion sent every signed-in view's tiles to OSM's servers, default-on
 *   traffic its policy forbids, and asked them for levels past their 19.  `tiles=free`, for
 *   Share's anonymous default-on layer, takes no ion and no OpenStreetMap
 *   (whose tile policy forbids default-on traffic): the months' Blue Marble,
 *   USGS's imagery in the US and Mapterhorn's terrain (freeTiles.js).  Bldrs
 *   hosts only: on celestiary's it is the default.
 *
 * @param {string} origin The host's, already allowed
 * @param {string} search The page's query string
 * @param {{celestiary: string, bldrs: string}} tokens Build-time ion tokens
 * @returns {{imagery: 'osm'|'ion'|'free'|'default', token: string}}
 */
export function guestTiles(origin, search, {celestiary, bldrs}) {
  const tiles = new URLSearchParams(search).get('tiles')
  // The free tier for any allowed host: it costs no one anything (no key,
  // no ion), so Bldrs' local development on localhost and the example hosts
  // may draw it too.
  if (tiles === 'free') {
    return {imagery: 'free', token: ''}
  }
  if (isBldrsHost(origin)) {
    return tiles === 'ion' ? {imagery: 'ion', token: bldrs} : {imagery: 'osm', token: ''}
  }
  if (tiles === 'open') {
    return {imagery: 'osm', token: ''}
  }
  return {imagery: 'default', token: celestiary}
}


/**
 * OpenStreetMap's imagery as a globe's base layer (cesiumBody.js
 * createWidget's `baseLayer`).
 *
 * @param {object} Cesium
 * @returns {object} An ImageryLayer
 */
export function osmBaseLayer(Cesium) {
  return new Cesium.ImageryLayer(new Cesium.OpenStreetMapImageryProvider({url: OSM_TILES, maximumLevel: OSM_MAX_LEVEL}))
}


/**
 * ion's world imagery over a base that has no months to blend it into, as a
 * plain layer on top, once the camera nears the ground (cesiumBody.js
 * requestIon calls it as `body.addIonImagery`).  On a failure the base stays.
 *
 * @param {object} body From createWidget
 */
export function addWorldImagery(body) {
  const {Cesium, widget} = body
  Cesium.createWorldImageryAsync()
      .then((provider) => {
        widget.imageryLayers.addImageryProvider(provider)
      })
      .catch((err) => console.warn('[cesium guest] ion world imagery unavailable; keeping the base imagery',
          err?.statusCode ?? ''))
}
