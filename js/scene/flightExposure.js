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
 * of a second (FLIGHT_ADAPTATION), held at the most it reaches, and the
 * arrival's exposure comes in only as the destination's disc grows
 * (flightSpanStops): it shows first overexposed, with the stars still out,
 * its highlights compressed so its clouds show (compressHighlights).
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
 * Stops over the arrival's exposure a flight may show the destination at,
 * per halving of its distance still to go (its disc's angular radius over
 * its radius on arriving): the sky's exposure holds until the disc is big
 * enough that this cap comes under it, then the exposure comes down five
 * stops for each doubling of the disc.  The sky's exposure is some 20
 * stops over a sunlit Earth's, which the cap reaches with the disc 6% of
 * its size on arriving; it is 16.6 at 10% (the brightest stars out, the
 * clouds' pattern showing on the disc), 10 at a quarter, 5 at half.  At 4
 * a halving the disc at 8% (13.6 stops) had a few faint stars round it;
 * at 2.5, none by 15%.
 */
export const FLIGHT_STOPS_PER_HALVING = 5


/**
 * How far the frame may stand from the arrival's exposure, stops, with the
 * destination's disc this size: FLIGHT_STOPS_PER_HALVING per halving of
 * its size on arriving, and none on arriving, whatever the disc does (the
 * travel's progress to the eighth takes it to 0: a flight that ends farther
 * out than it passed).
 *
 * @param {number} radiusNow The disc's angular radius now, radians
 * @param {number} radiusArrival And on arriving
 * @param {number} progress The travel's, 0 to 1
 * @returns {number} Stops, at least 0; Infinity while the disc is a point
 */
export function flightSpanStops(radiusNow, radiusArrival, progress) {
  const p = Math.min(Math.max(Number.isFinite(progress) ? progress : 0, 0), 1)
  const late = 1 - (p ** 8)
  if (!(radiusArrival > 0) || !(radiusNow > 0)) {
    return late > 0 ? Infinity : 0
  }
  const size = Math.min(radiusNow / radiusArrival, 1)
  return FLIGHT_STOPS_PER_HALVING * Math.log2(1 / size) * late
}


/**
 * A flight's exposure: the sky's (the meter's on the way, held at the most
 * it has reached, so the destination's own glare as it grows doesn't stop
 * it down), within `spanStops` of the arrival's either way.
 *
 * @param {number} sky The held sky exposure
 * @param {number} arrival The arrival's exposure
 * @param {number} spanStops flightSpanStops's
 * @returns {number}
 */
export function flightExposure(sky, arrival, spanStops) {
  if (!(arrival > 0)) {
    return sky
  }
  if (!(sky > 0)) {
    return arrival
  }
  const stops = Math.log2(sky / arrival)
  const span = Math.max(spanStops, 0)
  return arrival * (2 ** Math.min(Math.max(stops, -span), span))
}


/** Stops over the arrival's exposure where the compression is full */
export const FLIGHT_COMPRESS_FULL_STOPS = 3


/**
 * The highlight compression's strength in a flight's frame, 0 to 1
 * (compressHighlights): full from FLIGHT_COMPRESS_FULL_STOPS over the
 * arrival's exposure, none at it, so a frame on arriving is the plain tone
 * map's.
 *
 * @param {number} exposure The frame's
 * @param {number} arrival The arrival's
 * @returns {number}
 */
export function flightCompression(exposure, arrival) {
  if (!(exposure > 0) || !(arrival > 0)) {
    return 0
  }
  return Math.min(Math.max(Math.log2(exposure / arrival) / FLIGHT_COMPRESS_FULL_STOPS, 0), 1)
}


/**
 * Values over this, before the tone map, are compressed in a flight's frame
 * (compressHighlights): about a sunlit surface's mid-tones at its own
 * exposure.
 */
export const COMPRESS_KNEE = 0.25


/**
 * Knees per stop over it, compressed: 0.2, so the 19 stops from the knee
 * to a cloud at the sky's exposure (17 over a sunlit Earth's) fit under
 * PBR Neutral's white (1.2), and a cloud against the sea (some four
 * stops) is 0.2 apart however overexposed.  At 0.1 over a knee of 0.5
 * (half the separation) the disc at six stops over read as flat blue.
 */
export const COMPRESS_SLOPE = 0.2


/**
 * A flight's highlight compression, as the atmosphere pass's GLSL
 * (COMPRESS_GLSL) does it before the tone map: over COMPRESS_KNEE the
 * brightest channel goes logarithmically, the colour scaled with it, so an
 * overexposed disc keeps its structure where the tone map alone made it
 * white.  `strength` mixes it in (flightCompression).
 *
 * @param {number} peak The brightest channel, exposure units
 * @param {number} strength 0 to 1
 * @returns {number} The peak after
 */
export function compressHighlights(peak, strength) {
  if (!(peak > COMPRESS_KNEE) || !(strength > 0)) {
    return peak
  }
  const compressed = COMPRESS_KNEE * (1 + (COMPRESS_SLOPE * Math.log2(peak / COMPRESS_KNEE)))
  return peak + ((compressed - peak) * Math.min(strength, 1))
}


/** GLSL: vec3 flightCompress(vec3), as compressHighlights on the peak. */
export const COMPRESS_GLSL = `
uniform float uFlightCompress;
vec3 flightCompress(vec3 c) {
  float p = max(c.r, max(c.g, c.b));
  if (uFlightCompress <= 0.0 || !(p > ${COMPRESS_KNEE.toFixed(2)}) || isinf(p)) return c;
  float q = ${COMPRESS_KNEE.toFixed(2)} * (1.0 + ${COMPRESS_SLOPE.toFixed(2)} * log2(p / ${COMPRESS_KNEE.toFixed(2)}));
  return c * (mix(p, q, uFlightCompress) / p);
}
`


/**
 * The `over` mode's multiplier on a flight's live exposure: `overStops`
 * where the meter's gain is near the dark ceiling (nothing lit in the
 * frame), fading out between FLIGHT_OVER_FULL_STOPS and
 * FLIGHT_OVER_NONE_STOPS below it, and to none as the
 * travel ends (`weight`: its progress to the eighth).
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
