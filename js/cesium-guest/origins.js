// Which celestiary may embed the Cesium guest page (design/CesiumGuest.md):
// the guest takes messages only from an allowed origin, posts only to the
// host's, and fetches celestiary's data only from one.  The host finds the
// guest's origin on its own list (CESIUM_GUEST_ORIGINS, below).  Pure.

import {isAllowedOrigin} from '../layer/origins.js'


/* global __CESIUM_GUEST_HOSTS__, __CESIUM_GUEST_ORIGINS__, __CESIUM_GUEST_PAGE__ */
/**
 * The hosts that may embed the guest: celestiary's production site, the
 * maintainer's own github.io site (portal's demos, among them a host for this
 * guest, and the example host deployed beside the guest:
 * design/CesiumGuestAPI.md, "The example host"), and local development.  A
 * build adds more with CESIUM_GUEST_HOSTS (comma-separated;
 * esbuild/common.js), never at run time.
 */
export const CESIUM_GUEST_HOSTS = [
  'https://celestiary.org',
  'https://celestiary.github.io',
  'https://pablo-mayrgundter.github.io',
  // The maintainer's github.io site's own domain since 2026-12 (the old
  // address redirects to it): portal's demos and the example host.
  'https://pmy.party',
  'http://localhost:*',
  'http://127.0.0.1:*',
  ...listFrom(typeof __CESIUM_GUEST_HOSTS__ === 'string' ? __CESIUM_GUEST_HOSTS__ : ''),
]


/**
 * Where celestiary may load the guest from: its own site on another site's
 * domain (pablo-mayrgundter/cesium-portal's Pages: each *.github.io is a
 * site of its own, so the guest runs in a process of its own;
 * .github/workflows/cesium-guest.yml deploys it there), celestiary's own
 * site (its build serves the guest page too, so a PR preview can load its
 * own: the same origin, so the same process, but the same wire), and local
 * development.  A build adds more with CESIUM_GUEST_ORIGINS.
 */
export const CESIUM_GUEST_ORIGINS = [
  // cesium-portal's Pages, on the maintainer's site's own domain since
  // 2026-12: pablo-mayrgundter.github.io redirects there, so a guest loaded
  // from the old address runs on this origin, and a host that didn't know it
  // ignored the guest until its 45 s fallback.
  'https://pmy.party',
  'https://pablo-mayrgundter.github.io',
  'https://celestiary.org',
  'http://localhost:*',
  'http://127.0.0.1:*',
  ...listFrom(typeof __CESIUM_GUEST_ORIGINS__ === 'string' ? __CESIUM_GUEST_ORIGINS__ : ''),
]


/**
 * The guest's page for `?cesiumGuest=<url>`, if its origin is allowed.
 *
 * @param {?string} asked The URL given, or none
 * @param {Array<string>} [allowed]
 * @returns {?URL} The page, or null for none or one not allowed
 */
export function guestPage(asked, allowed = CESIUM_GUEST_ORIGINS) {
  if (!asked) {
    return null
  }
  let url
  try {
    url = new URL(asked)
  } catch {
    return null
  }
  if (!isAllowedOrigin(url.origin, allowed)) {
    return null
  }
  return url.pathname.endsWith('/') ? new URL('cesium-guest.html', url) : url
}


/**
 * The base the guest fetches celestiary's data from (`?data=`), if it is on
 * an allowed host.
 *
 * @param {?string} asked
 * @param {Array<string>} [allowed]
 * @returns {?string}
 */
export function dataBase(asked, allowed = CESIUM_GUEST_HOSTS) {
  if (!asked) {
    return null
  }
  try {
    return isAllowedOrigin(new URL(asked).origin, allowed) ? asked : null
  } catch {
    return null
  }
}


/**
 * @param {string} list Comma-separated
 * @returns {Array<string>}
 */
function listFrom(list) {
  return list.split(',').map((o) => o.trim()).filter(Boolean)
}


/**
 * The guest page celestiary loads with no `cesiumGuest`: main's, deployed to cesium-portal's root; or a build's own,
 * CESIUM_GUEST_PAGE (esbuild/common.js), which a PR preview sets to its
 * guest's preview, under `pr-preview/pr-<n>/` there, so the two are of one
 * commit.
 */
export const DEFAULT_GUEST_PAGE = (typeof __CESIUM_GUEST_PAGE__ === 'string' && __CESIUM_GUEST_PAGE__) ||
  'https://pmy.party/cesium-portal/cesium-guest.html'


/**
 * The guest page's protocol, in its status (`guest`), so a host can tell a
 * guest page older than itself, which leaves out what it doesn't know:
 * 1, #309 and #310, Earth only; 2, the night lights' part, New York and
 * the landing height (design/CesiumGuest.md, phase 4); 3, the lights part
 * named 'emission' (was 'lights'; the host takes both) and the frame-end's
 * screen targets, view and projection, for the host's reprojection; 4, a
 * globe's frames sRGB-encoded linear light, its imagery decoded before it is
 * lit (HDR.md, "Colour spaces"), where they were stored values, unencoded;
 * 5, a globe's light floor (bodies.js albedoFloor), which the host's decode
 * takes out (CESIUM.md, "The ground's light"); 6, Earth's sea ice on the
 * view's day (`view.seaIce`; seaIce.js), where before it had none; 7, the
 * id of its scene's depth texture in its status (`depthTexture`), for the
 * host's exact depth (GuestPages.depthOf); 8, a view's day frame says the
 * lights' part follows (the frame-end's `continues`, portal-netgl 0.7.1), so
 * the host drains the two together (GuestPages.afterDrain); 9, Bldrs
 * Share's hosts and `tiles` (tiles.js): OpenStreetMap's imagery on
 * `tiles=open` and for Bldrs, and Bldrs' own ion token on `tiles=ion`; 10,
 * `tiles=free` (any allowed host): the Blue Marble with USGS imagery in the
 * US, on Mapterhorn terrain (freeTiles.js).
 */
export const GUEST_VERSION = 10


/**
 * Where Cesium runs: on a page of its own, the default since 2026-12-01
 * (design/CesiumGuest.md), unless `?cesium=page` asks for this page;
 * `?cesiumGuest=<url>` for another copy of the guest page (a local server, a
 * preview), if allowed.  `?cesium=iframe`, the switch before, still works.
 *
 * @param {string} search location.search
 * @returns {?URL} The guest page, or null for Cesium on this page
 */
export function guestOptions(search) {
  const params = new URLSearchParams(search ?? '')
  if (params.get('cesium') === 'page') {
    return null
  }
  const asked = params.get('cesiumGuest')
  const page = guestPage(asked)
  if (asked && !page) {
    console.warn(`[cesium layer] ignoring cesiumGuest=${asked}: not an allowed origin (js/cesium-guest/origins.js)`)
  }
  return page ?? new URL(DEFAULT_GUEST_PAGE)
}
