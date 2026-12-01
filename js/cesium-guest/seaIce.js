import {SEA_ICE_RGB} from '../scene/seaice/seaIceShader.js'


/**
 * Earth's sea ice on the Cesium guest page (design/CesiumGuest.md; CESIUM.md,
 * "Sea ice"), as celestiary's own page draws it on its Cesium: an imagery
 * layer of the day's map (cesium/seaIceLayer.js), from a map of this page's
 * own (seaice/SeaIceMap.js), which fetches the day's tiles from NASA GIBS.
 * The host sends the day its map shows and whether the ice is shown (the 'W'
 * setting) in each view (`view.seaIce`, CesiumLayers._seaIceView), never the
 * map's bytes.  The map's code is a chunk, imported once the view first asks
 * for ice; with none asked for (another body, a host before it, 'W' off from
 * the start), none is loaded or fetched.  GIBS's credit is the host's: its
 * own map is of the same day (Planet.newSeaIceNode).
 *
 * @param {function(): Promise<object>} [load] The map's module (SeaIceMap.js:
 *   its default, the class, and syncSeaIceLayer); for tests
 * @returns {{apply: function(object, *): void, status: function(): ?object}}
 *   `apply(body, view.seaIce)` each frame, before it renders; `status()` the
 *   map's, for checks
 */
export function guestSeaIce(load = () => import('../scene/seaice/SeaIceMap.js')) {
  let loading = null
  let mod = null
  let map = null
  let failed = false
  const apply = (body, seaIce) => {
    if (!seaIce || typeof seaIce !== 'object') {
      return
    }
    const on = seaIce.on !== false
    if (!map) {
      if (on && typeof seaIce.day === 'string') {
        loading ??= load().then((m) => {
          mod = m
          const {default: SeaIceMap} = m
          // Shown from the first frame it's drawn in: it fades in then.
          map = new SeaIceMap({shown: () => true})
        }).catch((err) => {
          console.warn('[cesium guest] couldn\'t load the sea ice\'s code; none drawn', err)
        })
      }
      return
    }
    // Never in the way of the frame: the host waits for it.
    try {
      map.show(seaIce.day)
      if (on) {
        map.drawn()
      }
      mod.syncSeaIceLayer(body, map, on, SEA_ICE_RGB)
    } catch (err) {
      if (!failed) {
        failed = true
        console.warn('[cesium guest] the sea ice failed; Earth carries on without it', err)
      }
    }
  }
  const status = () => (map ? {...map.status, version: map.version, gain: map.gain()} : null)
  return {apply, status}
}
