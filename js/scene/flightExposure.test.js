import {describe, expect, it} from 'bun:test'
import {ADAPTATION} from './observer/instrument.js'
import {
  COMPRESS_KNEE, FLIGHT_ADAPTATION, FLIGHT_COMPRESS_FULL_STOPS, FLIGHT_MODE_DEFAULT, FLIGHT_MODES,
  FLIGHT_OVER_FULL_STOPS, FLIGHT_OVER_NONE_STOPS, FLIGHT_OVER_STOPS, FLIGHT_STOPS_PER_HALVING, compressHighlights,
  flightBoost, flightCompression, flightExposure, flightMode, flightSpanStops,
} from './flightExposure.js'


describe('flightExposure', () => {
  it('adapts faster than the eye, every way', () => {
    for (const k of ['upSeconds', 'downSeconds', 'exposureSeconds']) {
      expect(FLIGHT_ADAPTATION[k]).toBeLessThan(ADAPTATION[k])
    }
  })

  it('picks a mode by the URL, the default for anything else', () => {
    expect(flightMode('eye')).toBeNull()
    expect(flightMode('fast')).toBe(FLIGHT_MODES.fast)
    expect(flightMode('over').overStops).toBe(FLIGHT_OVER_STOPS)
    expect(flightMode(null)).toBe(FLIGHT_MODES[FLIGHT_MODE_DEFAULT])
    expect(flightMode('toString')).toBe(FLIGHT_MODES[FLIGHT_MODE_DEFAULT])
  })

  it('lets the frame stand further from the arrival the smaller the disc', () => {
    expect(flightSpanStops(0, 0.3, 0.5)).toBe(Infinity)
    expect(flightSpanStops(0.15, 0.3, 0)).toBeCloseTo(FLIGHT_STOPS_PER_HALVING, 9)
    expect(flightSpanStops(0.075, 0.3, 0)).toBeCloseTo(2 * FLIGHT_STOPS_PER_HALVING, 9)
    expect(flightSpanStops(0.3, 0.3, 0)).toBe(0)
    expect(flightSpanStops(0.6, 0.3, 0)).toBe(0)
    // None on arriving, whatever the disc does.
    expect(flightSpanStops(0.01, 0.3, 1)).toBe(0)
    expect(flightSpanStops(0, 0, 1)).toBe(0)
  })

  it('holds the sky until the disc is big enough, then comes down by stops', () => {
    const arrival = 1e-4
    const sky = arrival * (2 ** 17)
    // A point: the sky's.
    expect(flightExposure(sky, arrival, Infinity)).toBe(sky)
    expect(flightExposure(sky, arrival, 20)).toBe(sky)
    // Resolved: capped over the arrival's.
    expect(flightExposure(sky, arrival, 8)).toBeCloseTo(arrival * 256, 12)
    expect(flightExposure(sky, arrival, 0)).toBe(arrival)
    // From a sky darker than the arrival (the Sun in view), up to it.
    expect(flightExposure(arrival / 64, arrival, 3)).toBeCloseTo(arrival / 8, 12)
    expect(flightExposure(arrival / 64, arrival, 0)).toBe(arrival)
    expect(flightExposure(sky, 0, 3)).toBe(sky)
  })

  it('compresses highlights only while over the arrival\'s exposure', () => {
    expect(flightCompression(1, 1)).toBe(0)
    expect(flightCompression(0.5, 1)).toBe(0)
    expect(flightCompression(2 ** FLIGHT_COMPRESS_FULL_STOPS, 1)).toBe(1)
    expect(flightCompression(2 ** 10, 1)).toBe(1)
    expect(flightCompression(0, 1)).toBe(0)
    // Under the knee, untouched; over it, a fifth of a knee per stop.
    expect(compressHighlights(COMPRESS_KNEE * 0.9, 1)).toBe(COMPRESS_KNEE * 0.9)
    expect(compressHighlights(COMPRESS_KNEE * 1024, 1)).toBeCloseTo(COMPRESS_KNEE * 3, 9)
    // The sky's 17 stops over a sunlit cloud: under white.
    expect(compressHighlights(0.8 * (2 ** 17), 1)).toBeLessThan(1.25)
    expect(compressHighlights(COMPRESS_KNEE * 1024, 0)).toBe(COMPRESS_KNEE * 1024)
    // A cloud four stops over the sea at ten stops over: apart by 0.2.
    const sea = COMPRESS_KNEE * 64
    expect(compressHighlights(sea * 16, 1) - compressHighlights(sea, 1)).toBeCloseTo(0.2, 9)
  })

  it('boosts a dark frame only, and not on arriving', () => {
    const dark = 1e4
    expect(flightBoost(dark, dark, 3, 0)).toBe(8)
    expect(flightBoost(dark, dark, 0, 0)).toBe(1)
    // A star field, a few stops under the ceiling, gets it all; it fades
    // out further below.
    expect(flightBoost(dark / (2 ** FLIGHT_OVER_FULL_STOPS), dark, 3, 0)).toBe(8)
    const mid = (FLIGHT_OVER_FULL_STOPS + FLIGHT_OVER_NONE_STOPS) / 2
    expect(flightBoost(dark / (2 ** mid), dark, 3, 0)).toBeCloseTo(2 ** 1.5, 9)
    expect(flightBoost(dark / (2 ** FLIGHT_OVER_NONE_STOPS), dark, 3, 0)).toBe(1)
    expect(flightBoost(1, dark, 3, 0)).toBe(1)
    // And as the arrival takes over.
    expect(flightBoost(dark, dark, 3, 0.5)).toBeCloseTo(2 ** 1.5, 9)
    expect(flightBoost(dark, dark, 3, 1)).toBe(1)
    expect(flightBoost(0, dark, 3, 0)).toBe(1)
  })
})
