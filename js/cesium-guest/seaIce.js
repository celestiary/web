import {dataUrl} from '../dataUrl.js'
import {SEA_ICE_RGB} from '../scene/seaice/seaIceShader.js'


/**
 * Earth's sea ice on the Cesium guest page (design/CesiumGuest.md; CESIUM.md,
 * "Sea ice"), as celestiary's own page draws it on its Cesium: an imagery
 * layer of the day's map (cesium/seaIceLayer.js), from a map of this page's
 * own (seaice/SeaIceMap.js), which fetches the day's tiles from NASA GIBS.
 * The host sends the day its map shows (or, while its clock steps, the time
 * of the atlas frame it draws: the guest blends the same frames from the
 * same bundled files, SeaIceAtlas.js) and whether the ice is shown (the 'W'
 * setting) in each view (`view.seaIce`, GuestPages._seaIceView), never the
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
    const atlas = typeof seaIce.atlas === 'number' && Number.isFinite(seaIce.atlas)
    if (!map) {
      // A day to show, or the atlas's time (a host whose clock stepped
      // before its first day was in has only that).
      if (on && (typeof seaIce.day === 'string' || atlas)) {
        loading ??= load().then((m) => {
          mod = m
          const {default: SeaIceMap} = m
          // Shown from the first frame it's drawn in: it fades in then.  The
          // atlas's files from the host's data (dataUrl, set by the page).
          map = new SeaIceMap({shown: () => true, atlasUrl: dataUrl})
        }).catch((err) => {
          console.warn('[cesium guest] couldn\'t load the sea ice\'s code; none drawn', err)
        })
      }
      return
    }
    // Never in the way of the frame: the host waits for it.
    try {
      // The host's atlas frame while its clock steps, else its day.
      if (atlas) {
        map.showAtlas(seaIce.atlas)
      } else {
        map.show(seaIce.day)
      }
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
