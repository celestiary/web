import {
  CLOUD_HEIGHT_M, FAR_FIELD_FADE_M, SHELL_FADE_M, VOLUME_FADE_M, farFieldOpacity, shellOpacity,
} from './CloudShell.js'
import {Matrix3, Vector3, Vector4} from 'three'
import {
  DEFAULT_SCALE, DETAIL_SCALE_M, MOVING_FRAMES, SHAPE_SCALE_M, STILL_EYE_M, STILL_FRAMES, STILL_ROTATION, STILL_SUN_RAD,
  cloudOptions, historyFrames, inputsUnchanged, noiseOrigin, volumeShare,
} from './CloudVolume.js'
import CloudVolume from './CloudVolume.js'


describe('volumeShare and shellOpacity', () => {
  const at = (overDeck) => CLOUD_HEIGHT_M + overDeck

  it('bring the volume in over the whole shell, then take the shell out from under it', () => {
    const [top, mid] = VOLUME_FADE_M
    const [, bottom] = SHELL_FADE_M
    expect(mid).toBe(SHELL_FADE_M[0])
    expect([top, bottom]).toEqual(FAR_FIELD_FADE_M)
    // Above the band: the shell alone.
    expect(volumeShare(at(top + 1))).toBe(0)
    expect(shellOpacity(at(top + 1), 1)).toBe(1)
    // The upper half: the volume comes in, the shell stays whole.
    const upper = at((top + mid) / 2)
    expect(volumeShare(upper)).toBeCloseTo(0.5, 12)
    expect(shellOpacity(upper, 1)).toBe(1)
    // Where they meet: both whole.
    expect(volumeShare(at(mid))).toBe(1)
    expect(shellOpacity(at(mid), 1)).toBe(1)
    // The lower half: the shell goes, the volume stays.
    const lower = at((mid + bottom) / 2)
    expect(volumeShare(lower)).toBe(1)
    expect(shellOpacity(lower, 1)).toBeCloseTo(0.5, 12)
    // Under the band: the volume alone.
    expect(volumeShare(at(bottom - 1))).toBe(1)
    expect(shellOpacity(at(bottom - 1), 1)).toBe(0)
    expect(volumeShare(0)).toBe(1)
  })

  it('leave the shell its old fade while the volume is not ready', () => {
    for (const h of [at(30000), at(20000), at(14000), at(8000), at(4000), 0]) {
      expect(shellOpacity(h, 0)).toBe(farFieldOpacity(h))
    }
    // Half ready: halfway between the two.
    const h = at(8000)
    expect(shellOpacity(h, 0.5)).toBeCloseTo((farFieldOpacity(h) + shellOpacity(h, 1)) / 2, 12)
  })
})


describe('cloudOptions', () => {
  it('reads the page\'s clouds options', () => {
    expect(cloudOptions('')).toEqual({off: false, scale: DEFAULT_SCALE, noTemporal: false})
    expect(cloudOptions('?clouds=off')).toMatchObject({off: true})
    expect(cloudOptions('?clouds=full').scale).toBe(1)
    expect(cloudOptions('?clouds=quarter').scale).toBe(0.25)
    expect(cloudOptions('?perf=1&clouds=notemporal,full')).toMatchObject({noTemporal: true, scale: 1, off: false})
    expect(cloudOptions(undefined).off).toBe(false)
  })
})


describe('historyFrames', () => {
  it('accumulates a still view toward the mean, and caps a changing one at the exponential window', () => {
    expect(historyFrames(50, false, false)).toBe(0)
    // Still: n grows by one a frame, so the blend's weight n / (n + 1)
    // is 0, 1/2, 2/3, ... the running mean.
    let n = 0
    for (let i = 0; i < 5; i++) {
      n = historyFrames(n, false, true)
      expect(n).toBe(i + 1)
    }
    expect(historyFrames(STILL_FRAMES - 1, false, true)).toBe(STILL_FRAMES)
    expect(historyFrames(STILL_FRAMES, false, true)).toBe(STILL_FRAMES)
    // Changing: capped at MOVING_FRAMES, a weight of 0.9.
    expect(historyFrames(MOVING_FRAMES - 1, true, true)).toBe(MOVING_FRAMES)
    expect(historyFrames(MOVING_FRAMES, true, true)).toBe(MOVING_FRAMES)
    expect(MOVING_FRAMES / (MOVING_FRAMES + 1)).toBeCloseTo(0.9, 12)
    // A converged still history re-enters the window at its weight, not at zero.
    expect(historyFrames(STILL_FRAMES, true, true)).toBe(MOVING_FRAMES)
  })
})


describe('inputsUnchanged', () => {
  const tables = {atmos: {}, transmittance: {}, multiScatter: {}}
  const inputs = (over = {}) => ({
    eye: new Vector3(6371472, 0, 0), sun: new Vector3(0.6, 0.8, 0), viewToBody: new Matrix3(), proj: new Vector4(1, 2, 0, 0),
    opacity: 1, map: 3, width: 735, height: 418, atmosphere: {...tables}, ...over,
  })

  it('is the same view within the tolerances', () => {
    const a = inputs()
    expect(inputsUnchanged(a, inputs())).toBe(true)
    expect(inputsUnchanged(a, inputs({eye: new Vector3(6371472 + (STILL_EYE_M / 2), 0, 0)}))).toBe(true)
    expect(inputsUnchanged(a, inputs({sun: new Vector3(0.6, 0.8, STILL_SUN_RAD / 2)}))).toBe(true)
    const turned = new Matrix3()
    turned.elements[1] = STILL_ROTATION / 2
    expect(inputsUnchanged(a, inputs({viewToBody: turned}))).toBe(true)
  })

  it('holds the Sun to the frame before, so its drift at real time keeps a run still', () => {
    const a = inputs()
    let prev = a
    for (let i = 1; i <= 1000; i++) {
      // 0.75″ a frame, 20 fps at real time: 0.2° in all.
      const b = inputs({sun: new Vector3(0.6, 0.8, 0).applyAxisAngle(new Vector3(0, 0, 1), i * 3.6e-6)})
      expect(inputsUnchanged(a, b, prev)).toBe(true)
      prev = b
    }
    // A jump of the Sun from one frame to the next is a change.
    const jump = inputs({sun: new Vector3(0.6, 0.8, 0).applyAxisAngle(new Vector3(0, 0, 1), (1000 * 3.6e-6) + (STILL_SUN_RAD * 2))})
    expect(inputsUnchanged(a, jump, prev)).toBe(false)
  })

  it('is a changed view past them, or for any other input', () => {
    const a = inputs()
    expect(inputsUnchanged(a, inputs({eye: new Vector3(6371472 + (STILL_EYE_M * 2), 0, 0)}))).toBe(false)
    expect(inputsUnchanged(a, inputs({sun: new Vector3(0.6, 0.8, STILL_SUN_RAD * 2)}))).toBe(false)
    const turned = new Matrix3()
    turned.elements[5] = STILL_ROTATION * 2
    expect(inputsUnchanged(a, inputs({viewToBody: turned}))).toBe(false)
    expect(inputsUnchanged(a, inputs({proj: new Vector4(1, 2.1, 0, 0)}))).toBe(false)
    expect(inputsUnchanged(a, inputs({opacity: 0.5}))).toBe(false)
    expect(inputsUnchanged(a, inputs({map: 4}))).toBe(false)
    expect(inputsUnchanged(a, inputs({width: 736}))).toBe(false)
    expect(inputsUnchanged(a, inputs({atmosphere: {...tables, multiScatter: {}}}))).toBe(false)
  })
})


describe('noiseOrigin', () => {
  it('is near the eye, on whole periods of the shape and the detail, so the noise does not shift', () => {
    const eye = new Vector3(-4.1e6, 2.6e6, -4.3e6)
    const o = noiseOrigin(eye, new Vector3())
    expect(o.distanceTo(eye)).toBeLessThan(SHAPE_SCALE_M)
    for (const c of [o.x, o.y, o.z]) {
      expect(Number.isInteger(c / SHAPE_SCALE_M)).toBe(true)
      expect(Number.isInteger(c / DETAIL_SCALE_M)).toBe(true)
    }
    // The detail's octaves (3 and 9 times its frequency) tile with it.
    expect(Number.isInteger(SHAPE_SCALE_M / DETAIL_SCALE_M)).toBe(true)
  })
})


describe('the noise from a worker', () => {
  /** @returns {object} A worker that answers each request with bytes, or an error */
  function fakeWorker(fail = false) {
    const listeners = {message: new Set(), error: new Set()}
    return {
      posted: [],
      addEventListener: (type, fn) => listeners[type].add(fn),
      removeEventListener: (type, fn) => listeners[type].delete(fn),
      postMessage(msg) {
        this.posted.push(msg)
        queueMicrotask(() => {
          const data = fail ? {id: msg.id, error: 'no'} : {
            id: msg.id,
            shape: new Uint8Array((msg.shapeSize ** 3) * 4),
            detail: new Uint8Array((msg.detailSize ** 3) * 4),
            blue: new Uint8Array(msg.blueSize ** 2),
          }
          listeners.message.forEach((fn) => fn({data}))
        })
      },
    }
  }

  it('takes the worker\'s textures at the next update, and builds nothing here', async () => {
    const worker = fakeWorker()
    const volume = new CloudVolume(6.371e6, {texture: null}, {generate: true, noiseWorker: () => worker})
    expect(worker.posted.length).toBe(1)
    expect(volume.status.worker).toBe(true)
    volume.update()
    expect(volume.ready).toBe(false)
    await Promise.resolve()
    await Promise.resolve()
    volume.update()
    expect(volume.ready).toBe(true)
    const u = volume.material.uniforms
    expect(u.tShape.value.image.width).toBe(worker.posted[0].shapeSize)
    expect(u.tDetail.value.image.width).toBe(worker.posted[0].detailSize)
    expect(u.tBlueNoise.value.image.width).toBe(worker.posted[0].blueSize)
    expect(volume.status.ms).toBe(0)
  })

  it('builds it here, a slice a step, when the worker fails', async () => {
    const volume = new CloudVolume(6.371e6, {texture: null}, {generate: true, noiseWorker: () => fakeWorker(true)})
    await Promise.resolve()
    await Promise.resolve()
    expect(volume.status.worker).toBe(false)
    volume.update(0)
    expect(volume.status.shapeSlices).toBe(1)
    expect(volume.ready).toBe(false)
  })
})
