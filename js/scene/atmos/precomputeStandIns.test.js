import {describe, expect, it} from 'bun:test'
import {readFileSync} from 'fs'
import {descriptorUrl} from '../../bodyBundle.js'
import {
  precomputeInScatter, precomputeInScatterMs, precomputeMultiScatter, precomputeStandIns, precomputeTransmittance,
} from './AtmospherePrecompute.js'


/**
 * @param {string} name
 * @returns {object} The body's atmosphere, its measures ("8e3 m") as {scalar}
 */
function atmosphereOf(name) {
  const raw = JSON.parse(readFileSync(`./public/${descriptorUrl(name)}`, 'utf8')).atmosphere
  const out = {}
  for (const [k, v] of Object.entries(raw)) {
    out[k] = typeof v === 'string' && /^[-\d.e+]+\s*\w+$/.test(v) ? {scalar: parseFloat(v)} : v
  }
  return out
}


/**
 * @param {object} material
 * @returns {string} What three's program cache keys a ShaderMaterial on
 */
const programOf = (material) => JSON.stringify([material.vertexShader, material.fragmentShader, material.defines ?? {}])


describe('precomputeStandIns', () => {
  for (const body of ['earth', 'mars']) {
    it(`has a program for each that ${body}'s tables draw with, and no other`, () => {
      const atmos = atmosphereOf(body)
      const drawn = new Set()
      const renderer = {
        setRenderTarget() {},
        render: (scene) => scene.traverse((o) => o.material && drawn.add(programOf(o.material))),
      }
      const R = 6.4e6
      const t = precomputeTransmittance(renderer, atmos, R)
      precomputeInScatter(renderer, atmos, R, t)
      const m = precomputeMultiScatter(renderer, atmos, R, t, 0.3)
      precomputeInScatterMs(renderer, atmos, R, t, m)
      const standIns = new Set(precomputeStandIns(atmos).map(programOf))
      expect(drawn.size).toBeGreaterThanOrEqual(5)
      expect([...standIns].sort()).toEqual([...drawn].sort())
    })
  }
})
