import {describe, expect, it} from 'bun:test'
import {SYNC_CALLS, countLayersAdded, loadOf, viewMoved, watchSyncCalls} from './load.js'


describe('the guest\'s GL calls that wait on the GPU process', () => {
  it('are timed and counted, and the count starts again at each take', () => {
    let t = 0
    const proto = {
      getProgramParameter(p) {
        t += 7
        return p * 2
      },
      getError() {
        t += 1
        return 0
      },
      drawArrays() {
        t += 100
      },
    }
    const sync = watchSyncCalls(proto, () => t)
    const gl = Object.create(proto)
    expect(gl.getProgramParameter(21)).toBe(42)
    gl.getProgramParameter(1)
    gl.getError()
    // Not one that waits: not timed.
    gl.drawArrays()
    expect(sync.take()).toEqual({calls: 3, ms: 15, slowest: 'getProgramParameter'})
    expect(sync.take()).toEqual({calls: 0, ms: 0, slowest: null})
    expect(SYNC_CALLS).toContain('readPixels')
  })

  it('leaves out what the context hasn\'t, and a context of none', () => {
    expect(watchSyncCalls({}).take()).toEqual({calls: 0, ms: 0, slowest: null})
    expect(watchSyncCalls(undefined).take().calls).toBe(0)
  })

  it('times a call that throws', () => {
    let t = 0
    const proto = {
      readPixels() {
        t += 3
        throw new Error('lost')
      },
    }
    const sync = watchSyncCalls(proto, () => t)
    expect(() => proto.readPixels()).toThrow('lost')
    expect(sync.take()).toEqual({calls: 1, ms: 3, slowest: 'readPixels'})
  })
})


describe('how far a view moved', () => {
  it('is metres and degrees from the one before, none for the first', () => {
    const a = {position: [1, 2, 3], direction: [0, 0, -1]}
    const b = {position: [4, 6, 3], direction: [0, Math.sin(Math.PI / 180), -Math.cos(Math.PI / 180)]}
    expect(viewMoved(null, a)).toBe(null)
    const moved = viewMoved(a, b)
    expect(moved.m).toBe(5)
    expect(moved.deg).toBeCloseTo(1, 3)
    expect(viewMoved(a, a)).toEqual({m: 0, deg: 0})
  })
})


describe('what the guest\'s Cesium is loading', () => {
  const body = () => {
    const added = []
    const layers = {
      length: 2,
      get: (i) => [{}, {imageryProvider: {workers: {made: 9, pending: new Map([[1, {}]]), workers: [{queue: [1, 2]}, {queue: []}]}}}][i],
      layerAdded: {addEventListener: (f) => added.push(f)},
    }
    return {
      added,
      body: {
        frames: 12,
        widget: {
          imageryLayers: layers,
          scene: {globe: {_surface: {_tileLoadQueueHigh: [1], _tileLoadQueueMedium: [], _tileLoadQueueLow: [1, 2],
            _tilesToRender: [1, 2, 3], _tileReplacementQueue: {count: 140}}}},
        },
        Cesium: {RequestScheduler: {statistics: {numberOfActiveRequests: 4, numberOfActiveRequestsEver: 80,
          numberOfAttemptedRequests: 95, numberOfCancelledRequests: 2, numberOfCancelledActiveRequests: 1,
          numberOfFailedRequests: 3}}},
      },
    }
  }

  it('is the globe\'s queues, its tiles, the requests, the layers and ion\'s detail tiles', () => {
    const {body: b, added} = body()
    countLayersAdded(b)
    added.forEach((f) => f())
    expect(loadOf(b, {idleMs: 5})).toEqual({
      frames: 12, queue: [1, 0, 2], rendered: 3, cached: 140, layers: 2, layersAdded: 1,
      requests: {active: 4, started: 80, attempted: 95, cancelled: 3, failed: 3},
      detail: {made: 9, waiting: 3},
      idleMs: 5,
    })
  })

  it('is a tileset\'s requests and tiles processing, for the Moon and Mars', () => {
    const load = loadOf({frames: 1, widget: {scene: {}}, tileset: {statistics: {numberOfPendingRequests: 6, numberOfTilesProcessing: 2}}})
    expect(load).toEqual({frames: 1, pending: 6, processing: 2})
  })
})
