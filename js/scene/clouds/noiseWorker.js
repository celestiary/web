/**
 * The volumetric clouds' noise, off the main thread (atmos/clouds.md, "The
 * noise"): a worker of its own build (esbuild/common.js noiseWorkerConfig,
 * docs/clouds/noise-worker.js).  Built between frames on the main thread
 * instead, it took 6 ms of every frame for about a second of CPU, through
 * the first flight to Earth (design/Transitions.md).
 *
 * A message: {id, shapeSize, detailSize, blueSize}.  The answer: {id, shape,
 * detail, blue}, the textures' bytes as cloudNoise makes them, transferred;
 * or {id, error}.
 */
import {blueNoise, detailNoise, shapeNoise} from './cloudNoise.js'


self.onmessage = ({data}) => {
  const {id, shapeSize, detailSize, blueSize} = data ?? {}
  try {
    const shape = shapeNoise(shapeSize)
    while (!shape.steps.next().done) {
      // a slice a step, all of them
    }
    const detail = detailNoise(detailSize)
    while (!detail.steps.next().done) {
      // the same
    }
    const blue = blueNoise(blueSize)
    self.postMessage({id, shape: shape.data, detail: detail.data, blue},
        [shape.data.buffer, detail.data.buffer, blue.buffer])
  } catch (err) {
    self.postMessage({id, error: String(err)})
  }
}
