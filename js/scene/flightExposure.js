/**
 * The exposure on a flight from the homepage (Celestiary._flyTo; HDR.md,
 * "Flights").  On a go (Scene.goTo) the exposure blends evenly in stops
 * from the meter's gain at the start to the arrival's, and the meter stops
 * reading on the way (ThreeUi.approach).  From the homepage, whose backdrop
 * is the Sun's stopped-down disc, that blend ran from the Sun's exposure to
 * Earth's sunlit disc's through the whole flight, both far too dark for a
 * star, and the space the camera crossed was black: a new visitor never
 * saw that there are stars to see.
 *
 * A flight instead adapts as a camera with a quick auto-exposure would:
 * the meter reads on the way and its gain follows the frame in a fraction
 * of a second (FLIGHT_ADAPTATION), and the arrival's exposure comes in only
 * as the destination's disc grows to its size on arriving (flightWeight).
 * The `over` mode goes beyond the dark-adapted eye where the frame is dark
 * (flightBoost): the star field overexposed, as a long photograph is, so
 * the stars and the Milky Way plainly show on the way.
 *
 * `?flightExposure=` chooses: `fast` (the default), `over`, or `eye` (as a
 * go, the blend by progress with the meter held).
 */


/**
 * A flight's adaptation, as the instrument's (observer/instrument.js
 * ADAPTATION), seconds per e-fold: a camera's quick auto-exposure, where
 * the eye's 0.75 s up from the Sun's stopped-down disc took seconds to show
 * a star.
 */
export const FLIGHT_ADAPTATION = Object.freeze({
  upSeconds: 0.12,
  downSeconds: 0.05,
  exposureSeconds: 0.08,
})


/** Stops over the dark-adapted eye a dark frame gets in the `over` mode */
export const FLIGHT_OVER_STOPS = 3


/**
 * Stops below the dark ceiling where the `over` mode's boost starts to fade
 * out, and where it's gone: a star field meters a few stops under the
 * ceiling (its brightest stars are its highlight: 2 to 6 stops on the way
 * to Earth), a lit body a dozen or more (Earth's disc, 20).
 */
export const FLIGHT_OVER_FULL_STOPS = 6
export const FLIGHT_OVER_NONE_STOPS = 12


/** The modes, by `?flightExposure=` */
export const FLIGHT_MODES = Object.freeze({
  eye: null,
  fast: Object.freeze({adaptation: FLIGHT_ADAPTATION, overStops: 0}),
  over: Object.freeze({adaptation: FLIGHT_ADAPTATION, overStops: FLIGHT_OVER_STOPS}),
})


/** The default mode */
export const FLIGHT_MODE_DEFAULT = 'fast'


/**
 * @param {?string} param `?flightExposure=`'s value
 * @returns {?{adaptation: object, overStops: number}} The mode's, or null
 *   for the eye's (a go's approach)
 */
export function flightMode(param) {
  const name = Object.hasOwn(FLIGHT_MODES, param ?? '') ? param : FLIGHT_MODE_DEFAULT
  return FLIGHT_MODES[name]
}


/**
 * How much of the arrival's exposure a flight's frame takes (the rest the
 * live meter's): by the destination's disc against its size on arriving,
 * squared, near its share of the frame.  So while it's a point or a small
 * disc the frame is exposed for what the camera sees (space, the stars),
 * and as it grows to fill the view the exposure comes to the arrival's.
 * Never less than the travel's progress to the eighth, so the flight ends
 * on the arrival's exposure whatever the disc does (a flight that ends
 * farther than it passed).
 *
 * @param {number} radiusNow The disc's angular radius now, radians
 * @param {number} radiusArrival And on arriving
 * @param {number} progress The travel's, 0 to 1
 * @returns {number} 0 to 1
 */
export function flightWeight(radiusNow, radiusArrival, progress) {
  const p = Math.min(Math.max(Number.isFinite(progress) ? progress : 0, 0), 1)
  const late = p ** 8
  if (!(radiusArrival > 0) || !(radiusNow >= 0)) {
    return late
  }
  const size = Math.min(radiusNow / radiusArrival, 1)
  return Math.max(size * size, late)
}


/**
 * The `over` mode's multiplier on a flight's live exposure: `overStops`
 * where the meter's gain is near the dark ceiling (nothing lit in the
 * frame), fading out between FLIGHT_OVER_FULL_STOPS and
 * FLIGHT_OVER_NONE_STOPS below it, and to none as the
 * arrival's exposure takes over (`weight`, flightWeight's).
 *
 * @param {number} gain The meter's gain over the keyed exposure
 * @param {number} darkGain The dark ceiling over the keyed exposure
 *   (METER_GAIN_MAX over keyedOverEarth)
 * @param {number} overStops
 * @param {number} weight
 * @returns {number} At least 1
 */
export function flightBoost(gain, darkGain, overStops, weight) {
  if (!(overStops > 0) || !(gain > 0) || !(darkGain > 0)) {
    return 1
  }
  const below = Math.max(Math.log2(darkGain / gain), 0)
  const dark = Math.min(Math.max((FLIGHT_OVER_NONE_STOPS - below) / (FLIGHT_OVER_NONE_STOPS - FLIGHT_OVER_FULL_STOPS), 0), 1)
  const w = Math.min(Math.max(weight, 0), 1)
  return 2 ** (overStops * dark * (1 - w))
}
