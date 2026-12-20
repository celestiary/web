import {describe, expect, it} from 'bun:test'
import {SphereGeometry} from 'three'
import {sphereGeometry} from './sphereGeometry.js'


describe('sphereGeometry', () => {
  it('is three\'s sphere, its positions scaled from a unit sphere and the rest shared', () => {
    for (const [w, h] of [[512, 256], [7, 3]]) {
      const want = new SphereGeometry(6.4e6, w, h)
      const got = sphereGeometry(6.4e6, w, h)
      const close = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= (Math.abs(b[i]) * 1e-6) + 1e-6)
      expect(close(got.attributes.position.array, want.attributes.position.array)).toBe(true)
      expect(close(got.attributes.normal.array, want.attributes.normal.array)).toBe(true)
      expect(close(got.attributes.uv.array, want.attributes.uv.array)).toBe(true)
      expect(got.index.array.constructor).toBe(want.index.array.constructor)
      expect(got.index.array.length).toBe(want.index.array.length)
      expect(got.index.array.every((v, i) => v === want.index.array[i])).toBe(true)
    }
    const want = new SphereGeometry(6.4e6, 32, 16)
    const got = sphereGeometry(6.4e6, 32, 16)
    const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= ((Math.abs(b[i]) * 1e-6) + 1e-6))
    expect(close(got.attributes.position.array, want.attributes.position.array)).toBe(true)
    expect(close(got.attributes.normal.array, want.attributes.normal.array)).toBe(true)
    expect([...got.attributes.uv.array]).toEqual([...want.attributes.uv.array])
    expect([...got.index.array]).toEqual([...want.index.array])
    expect(got.parameters.radius).toBe(6.4e6)
    const moon = sphereGeometry(1.7e6, 32, 16)
    expect(moon.attributes.normal).toBe(got.attributes.normal)
    expect(moon.index).toBe(got.index)
    expect(moon.attributes.position).not.toBe(got.attributes.position)
  })
})
