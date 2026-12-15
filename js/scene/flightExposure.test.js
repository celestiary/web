import {describe, expect, it} from 'bun:test'
import {ADAPTATION} from './observer/instrument.js'
import {
  FLIGHT_ADAPTATION, FLIGHT_MODE_DEFAULT, FLIGHT_MODES, FLIGHT_OVER_FULL_STOPS, FLIGHT_OVER_NONE_STOPS, FLIGHT_OVER_STOPS, flightBoost,
  flightMode, flightWeight,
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

  it('weighs the arrival by the disc against its size on arriving', () => {
    // A point: the live meter's.
    expect(flightWeight(1e-6, 0.3, 0.5)).toBeLessThan(1e-2)
    // A tenth the size, a hundredth of the weight.
    expect(flightWeight(0.03, 0.3, 0)).toBeCloseTo(0.01, 9)
    expect(flightWeight(0.15, 0.3, 0)).toBeCloseTo(0.25, 9)
    expect(flightWeight(0.3, 0.3, 0)).toBe(1)
    expect(flightWeight(0.6, 0.3, 0)).toBe(1)
    // Ends on the arrival whatever the disc does.
    expect(flightWeight(0, 0.3, 1)).toBe(1)
    expect(flightWeight(0, 0, 1)).toBe(1)
    expect(flightWeight(NaN, 0.3, NaN)).toBe(0)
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
