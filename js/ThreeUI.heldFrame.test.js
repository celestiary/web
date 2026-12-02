import {describe, expect, it} from 'bun:test'
import {PerspectiveCamera, Quaternion, Vector3} from 'three'
import {perf} from './perf/perf.js'


// Celestiary.test.js replaces './ThreeUI' with a stub for the whole run, in
// one process: the real one by a name the mock doesn't take (AGENTS.md).
const REAL_THREE_UI = './ThreeUI.js?real'
const {default: ThreeUi} = await import(REAL_THREE_UI)


describe('a frame held for a Cesium guest\'s (ThreeUi._drawFrame)', () => {
  const setup = () => {
    const camera = new PerspectiveCamera(45, 1.6, 1, 1e9)
    camera.position.set(0, 0, 1e7)
    camera.updateMatrixWorld()
    const seen = []
    const at = (what) => seen.push([what, camera.position.z, new Vector3().setFromMatrixPosition(camera.matrixWorld).z])
    const ui = {
      camera,
      _frameHeld: false,
      _heldAt: 0,
      guestWait: {frames: 0, ms: 0},
      _heldPose: {position: new Vector3(), quaternion: new Quaternion()},
      _livePose: {position: new Vector3(), quaternion: new Quaternion()},
      _firstFrameDrawn: true,
      renderer: {setRenderTarget: () => {}, render: () => {}, autoClear: true},
      layers: {composite: () => at('composite'), noteWait: () => {}},
      _updateAtmUniforms: () => {},
      _drawClouds: () => at('clouds'),
      _setCloudComposite: () => {},
      _updateNightSky: () => {},
      _atmMesh: {material: {uniforms: {uAtmEnabled: {value: 1}}}},
      _meter: () => {},
      _declutterLabels: () => {},
    }
    return {ui, camera, seen}
  }

  it('finishes with the pose its scene was drawn with, and the camera moved during the hold after', () => {
    // A drag moves the camera in its pointermove handler, which can run
    // while the frame waits for the guest: the composite and the cloud shell
    // drew for the new pose, the scene for the old (the ground slid under
    // the clouds with ?cesium=iframe).
    const {ui, camera, seen} = setup()
    // Held (renderLoop): the scene drawn at z = 1e7.
    ui._frameHeld = true
    ui._heldPose.position.copy(camera.position)
    ui._heldPose.quaternion.copy(camera.quaternion)
    // Input during the hold.
    camera.position.z = 2e7
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.1)
    camera.quaternion.copy(turn)
    ThreeUi.prototype._drawFrame.call(ui)
    expect(seen).toEqual([['composite', 1e7, 1e7], ['clouds', 1e7, 1e7]])
    // The live pose back, matrices too, for the next frame.
    expect(camera.position.z).toBe(2e7)
    expect(camera.quaternion.equals(turn)).toBe(true)
    expect(new Vector3().setFromMatrixPosition(camera.matrixWorld).z).toBe(2e7)
    expect(ui.guestWait.moved).toBe(1)
  })

  it('leaves a frame that wasn\'t held, or wasn\'t moved, as it is', () => {
    const {ui, camera, seen} = setup()
    camera.position.z = 3e7
    camera.updateMatrixWorld()
    ThreeUi.prototype._drawFrame.call(ui)
    ui._frameHeld = true
    ui._heldPose.position.copy(camera.position)
    ui._heldPose.quaternion.copy(camera.quaternion)
    ThreeUi.prototype._drawFrame.call(ui)
    expect(seen.map(([what, z]) => [what, z])).toEqual([['composite', 3e7], ['clouds', 3e7], ['composite', 3e7], ['clouds', 3e7]])
    expect(ui.guestWait.moved).toBeUndefined()
  })

  it('books the wait to ?perf=1\'s hold line, ended when the frame resumes', () => {
    const {ui} = setup()
    const calls = []
    const {begin, end} = perf
    perf.begin = (name) => calls.push(['begin', name]) && true
    perf.end = (name) => calls.push(['end', name])
    try {
      ui._frameHeld = true
      ThreeUi.prototype._drawFrame.call(ui)
    } finally {
      perf.begin = begin
      perf.end = end
    }
    expect(calls[0]).toEqual(['end', 'hold'])
  })
})
