/**
 * The order Cesium's globe loads its tiles in (#314; CESIUM.md, "Tile load
 * order").
 *
 * Cesium ranks a tile's load by (1 − cos θ) × distance, θ its angle off the
 * view's centre, lowest first (GlobeSurfaceTileProvider
 * computeTileLoadPriority).  Made for flying, where the screen's centre is
 * where the eye is.  In a view along the ground (377 m over Australia, to
 * the horizon) the near ground is at the bottom of the screen, 15–25° off
 * centre, and the terrain far out along the centre line is nearly dead
 * ahead: its tiny (1 − cos θ) outranks the near ground's few hundred
 * metres, and with hundreds of tiles in view the near ground loads last.
 * `?tilePriority=distance` loads the nearest first instead, for the A/B on
 * a real machine: on the guest page (the default), which the host passes it
 * to (GuestPages GUEST_SWITCHES); not on `?cesium=page`, whose code is in
 * the first load.
 */


/**
 * The load order a page asks for.
 *
 * @param {string} [search] location.search
 * @returns {?string} 'distance', or null for Cesium's own
 */
export function tilePriorityOf(search) {
  return new URLSearchParams(search ?? '').get('tilePriority') === 'distance' ? 'distance' : null
}


/**
 * Sets a globe's tile load order.
 *
 * @param {object} globe Cesium's (its tile provider is private: `_surface.tileProvider`)
 * @param {?string} priority From tilePriorityOf
 * @returns {boolean} Whether the order changed
 */
export function setTilePriority(globe, priority) {
  const provider = globe?._surface?.tileProvider
  if (priority !== 'distance' || !provider) {
    return false
  }
  // The tile's distance from the camera, which the traversal has just set
  // (QuadtreePrimitive, before queueTileLoad).
  provider.computeTileLoadPriority = (tile) => tile._distance
  return true
}
