/**
 * The Cesium guest page's host API, as types: what a host puts in the page's
 * URL, the messages it posts, and those the page posts back.  The contract
 * itself, with units, frames, defaults and how to use it, is
 * design/CesiumGuestAPI.md; js/cesium-guest/protocol.test.js fails when this
 * file, that doc and what the page reads (guest.js, cesiumBody.js applyView)
 * drift apart.
 *
 * Plain types for a host's own code: nothing here is imported at run time.
 * NetGL's own messages (`netgl:ready`, its batches, the frame-ends) are
 * portal-netgl's (its `NetGLFrameEnd`); `CesiumGuestFrameEnd` lists what this
 * page puts in its frame-ends.
 *
 * One interface per object, one field per line: protocol.test.js reads the
 * fields off the lines.
 */


/** ECEF metres (WGS84 for Earth), or a unit direction in ECEF. */
export type Vec3 = [number, number, number]

/** A 4×4 matrix, column-major, as WebGL takes it. */
export type Mat4 = number[]

/** The bodies the page draws: Earth; the Moon and Mars need the build's ion token. */
export type CesiumGuestBody = 'earth' | 'moon' | 'mars'

/**
 * The page's protocol (origins.js GUEST_VERSION), in every status's `guest`.
 * design/CesiumGuestAPI.md, "Versions", has what each added.
 */
export type CesiumGuestVersion = number


/**
 * The page's URL parameters (`cesium-guest.html?body=earth&…`), as strings
 * in the query.
 */
export interface CesiumGuestParams {
  /** The body to draw; default 'earth'. */
  body?: CesiumGuestBody
  /** 1-12: the month of Earth's first imagery (the views' `month` moves it); default the current UTC month. */
  month?: string
  /** The base of celestiary's data (the Blue Marble, the Moon's relief), on an allowed host: 'https://celestiary.org/'. */
  data?: string
  /** 'open': OpenStreetMap's imagery and no ion, for any host (light use only: OSM's tile policy forbids default-on traffic).  'ion': on a Bldrs Share host, ion on Bldrs' own token, its imagery over the months' Blue Marble, no OpenStreetMap (GUEST_VERSION 9; tiles.js guestTiles).  'free': for any allowed host, no ion and no OpenStreetMap: the months' Blue Marble, USGS's orthoimagery in the US, Mapterhorn's terrain (GUEST_VERSION 10; freeTiles.js).  Bldrs hosts draw OpenStreetMap's imagery, to its zoom 19, without 'free' or 'ion'. */
  tiles?: 'open' | 'ion' | 'free'
  /** The host's origin, when the browser gives neither location.ancestorOrigins nor a referrer; only an allowed one is taken. */
  host?: string
  /** '1': Cesium's shadow context runs its draws too (a comparison; off by default). */
  shadowDraws?: string
  /** celestiary only: another copy of slop-newyork for the city (its PR preview, a local server). */
  nycGuest?: string
  /** celestiary only: '1' draws the city's sun shadows. */
  nycShadows?: string
  /** celestiary only: '0' loads the city as it comes, not lean. */
  nycLean?: string
  /** Debugging: 'raw' shows ion's detail imagery's own tiles. */
  detail?: string
  /** Debugging: '0' makes the detail tiles on the main thread. */
  detailWorker?: string
}


/** Two months the date falls between, and b's share. */
export interface CesiumMonthBlend {
  /** 1-12 */
  a: number
  /** 1-12 */
  b: number
  /** 0-1: b's share */
  w: number
}


/** The Moon's earthshine, for its night side. */
export interface CesiumEarthshine {
  /** Earth's light at the Moon as a fraction of the Sun's (~1e-4 at new Moon). */
  level: number
  /** Toward Earth, in the Moon's ECEF frame (unit). */
  direction: Vec3
}


/** Earth's sea ice: the day the host's map shows, which the page fetches from NASA GIBS itself. */
export interface CesiumSeaIceView {
  /** 'YYYY-MM-DD', or null until the host has a day. */
  day: string | null
  /** While celestiary's clock steps: the time (Unix ms) of the atlas frame it draws, else null. */
  atlas?: number | null
  /** Whether the ice is shown; default true. */
  on?: boolean
}


/**
 * One frame's view (cesiumBody.js applyView).  The camera is Cesium's, in the
 * body's ECEF frame, metres.
 */
export interface CesiumView {
  /** The camera, ECEF metres. */
  position: Vec3
  /** Where the camera looks, ECEF, unit. */
  direction: Vec3
  /** The camera's up, ECEF, unit, at right angles to direction. */
  up: Vec3
  /** Cesium's field of view across the wider side of the frame, radians. */
  fov: number
  /** The frame's size, [width, height]: the guest canvas's CSS pixels, which are its drawing buffer's. */
  size: [number, number]
  /** The direction the Sun's light travels, from the Sun toward the body, ECEF, unit. */
  sunDirection: Vec3
  /** The vertical field of view, radians: when ion's detail imagery is asked for. */
  fovyRad: number
  /** The camera's height over the ground, metres: when ion's detail imagery is asked for; New York's range. */
  heightM: number
  /** Cesium's far plane, metres; default 5e8. */
  far?: number
  /** The screen-space error's scale, 1 or more (coarser); default 1. */
  detail?: number
  /** Earth's imagery's month, 1-12; default the page's first month. */
  month?: number
  /** The two months the date falls between, blended; default the month alone. */
  monthBlend?: CesiumMonthBlend
  /** The near plane as a share of the camera's height over the highest ground (0.02 when correcting late frames); none for Cesium's own. */
  nearShare?: number | null
  /** The share Cesium's own fit of its near plane is capped at, if not nearShare. */
  nearCap?: number | null
  /** celestiary only: the Moon's earthshine. */
  earthshine?: CesiumEarthshine | null
  /** celestiary only: Earth's sea ice on the host's day. */
  seaIce?: CesiumSeaIceView | null
}


/** Host → guest: draw one frame of this view. */
export interface CesiumViewMessage {
  type: 'cesium:view'
  /** The host's id for the view, echoed in the frame-end and the status. */
  viewId: number
  view: CesiumView
  /** celestiary only: draw the night lights' part after the day frame (its frame-end's part 'emission'). */
  lights?: boolean
  /** celestiary only: New York's switch (Earth). */
  nyc?: boolean
}


/** Host → guest: free New York now (celestiary only). */
export interface CesiumNewYorkMessage {
  type: 'cesium:newYork'
  on: false
}


/** Host → guest: the terrain's height at a place, from the tiles loaded so far. */
export interface CesiumHeightRequest {
  type: 'cesium:height'
  /** The host's id for the request, echoed in the answer. */
  id: number
  /** Degrees, geocentric on the host's sphere. */
  lat: number
  /** Degrees, east-positive. */
  lng: number
  /** The host's sphere's radius, metres; the place is taken along its ray to the ellipsoid. */
  radius: number
}


/** Guest → host: the answer to a CesiumHeightRequest. */
export interface CesiumHeightAnswer {
  type: 'cesium:height'
  id: number
  /** Metres over the ellipsoid, or null where no tile is loaded. */
  height: number | null
}


/** A credit, as data: draw it with your own elements (never as HTML). */
export interface CesiumCredit {
  /** Plain text, at most 300 characters. */
  text?: string
  /** An http(s) link. */
  href?: string
  /** An https or data:image logo. */
  img?: string
}


/** A status's timing: when the view came in and how long its frame took. */
export interface CesiumTiming {
  /** When the view came in: performance.timeOrigin + performance.now() on the guest, ms. */
  receivedAt: number
  /** From the view in to the frame's last batch posted, ms. */
  renderMs: number
  /** Cesium's render of the day frame, with the recording, ms; null if it didn't render. */
  cesiumMs: number | null
  /** The frame-ends' posts (the batch's transfer), ms. */
  postMs: number
}


/** Guest → host, after each view's frame: the page's state. */
export interface CesiumStatus {
  type: 'cesium:status'
  /** The view this status follows. */
  viewId: number
  /** Every tile for this view is in. */
  tilesLoaded: boolean
  /** Showable: nothing in view is a hole and most of it is at its level. */
  drawable: boolean
  /** Nothing in view is a hole. */
  noHoles: boolean
  /** The terrain's height under the camera, metres over the ellipsoid, within 100 km of it, sampled at most every 200 ms; else null. */
  groundHeight: number | null
  /** The page's protocol (GUEST_VERSION). */
  guest: CesiumGuestVersion
  /** The body has night lights, and their frame works. */
  night: boolean
  /** celestiary only: New York's state. */
  newYork: 'loading' | 'ready' | 'error' | null
  /** celestiary only: New York's load step, for its console. */
  newYorkStep: string | null
  /** The frame's timing. */
  timing: CesiumTiming
  /** The recorder's id of the depth texture Cesium's scene drew (receiver.replay.handleOf), or null. */
  depthTexture: number | null
  /** The credits, only when they changed since the last status (an empty array: none). */
  credits?: CesiumCredit[]
}


/** Guest → host: the page failed (Cesium's render, a load); it draws nothing more. */
export interface CesiumError {
  type: 'cesium:error'
  /** At most 300 characters. */
  message: string
}


/**
 * What the page puts in its frame-ends (portal-netgl's NetGLFrameEnd, with
 * `type: 'netgl:frame-end'`): the view's id, its part, and what a host
 * needs to correct a late frame to its camera now (cesiumFrameEnd).
 */
export interface CesiumGuestFrameEnd {
  type: 'netgl:frame-end'
  /** The CesiumViewMessage's viewId this frame was drawn for. */
  viewId?: number
  /** Absent for the day frame; 'emission' for the night lights' (celestiary only). */
  part?: 'emission'
  /** True on a day frame whose lights' part follows; the receiver holds it until then. */
  continues?: boolean
  /** The recorder ids of the framebuffers Cesium drew its scene into, for `reproject: {targets: 'named'}`. */
  screenTargets?: number[]
  /** The view Cesium drew with, ECEF metres → eye, column-major; absent for a frame of several frusta. */
  viewMatrix?: Mat4
  /** The projection Cesium drew with, with its one frustum's near and far; absent for several frusta. */
  projectionMatrix?: Mat4
}


/** Every message a host posts (receiver.post). */
export type CesiumGuestInbound = CesiumViewMessage | CesiumNewYorkMessage | CesiumHeightRequest

/** Every message of the page's own (the receiver's onControl). */
export type CesiumGuestOutbound = CesiumStatus | CesiumHeightAnswer | CesiumError
