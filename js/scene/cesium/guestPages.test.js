import {describe, expect, it} from 'bun:test'
import CesiumLayers from './CesiumLayers.js'
import GuestPages, {viewsPerSecond, waitWhile} from './guestPages.js'


/**
 * A CesiumLayers with its guest pages on a page whose query is `search`, and
 * Earth on one, ready, its frames in by hand.
 *
 * @param {string} search
 * @returns {object}
 */
function setup(search) {
  const L = new CesiumLayers({})
  L.guests = new GuestPages(L, 0, search)
  L._viewOf = () => ({size: [480, 300], heightM: 377, distanceScale: 4e4, position: [-3.9e6, -2.8e6, -4.1e6]})
  const posted = []
  const body = {
    name: 'earth', status: 'ready', remote: true, iframe: {style: {}}, waiting: null, holdUntil: 0,
    frames: 0, steps: {trips: 0, tripMs: 0}, trips: [],
    receiver: {post: (msg) => posted.push(msg)},
  }
  L.bodies.earth = body
  const post = () => L._postGuestViews([{name: 'earth', node: {}}])
  // The guest's frame of the view out, in.
  const land = () => L.guests._onFrame(body, {type: 'netgl:frame-end', viewId: body.waiting})
  return {L, body, posted, post, land}
}


describe('?cesiumWait=0, never waiting (#314)', () => {
  it('waits as lockstep while the body warms, by default, and never once its ground is on', () => {
    const {L, body, post, land} = setup('?cesiumWait=0')
    expect(L.guestWaitMs).toBe(0)
    expect(L.guests.waitWhile).toBe('warming')
    post()
    expect(body.lockstep).toBe(true)
    expect(L.awaitingGuests()).toBe(true)
    // The default waits: the uncorrected one, as no frame is in to correct.
    expect(body.holdUntil - body.postedAt).toBeCloseTo(100, 6)
    land()
    // Its tiles in: CesiumLayers.beforeRender shows it.
    body.tilesLoaded = true
    body.shown = true
    post()
    expect(body.lockstep).toBe(false)
    expect(L.awaitingGuests()).toBe(false)
  })

  it('waits whenever the guest\'s tiles are loading, with cesiumWaitWhile=loading', () => {
    const {L, body, post, land} = setup('?cesiumWait=0&cesiumWaitWhile=loading')
    body.shown = true
    body.tilesLoaded = false
    post()
    expect(body.lockstep).toBe(true)
    land()
    body.tilesLoaded = true
    post()
    expect(body.lockstep).toBe(false)
    expect(L.awaitingGuests()).toBe(false)
  })

  it('never waits with cesiumWaitWhile=never, as before', () => {
    const {L, body, post} = setup('?cesiumWait=0&cesiumWaitWhile=never')
    post()
    expect(body.lockstep).toBe(false)
    expect(L.awaitingGuests()).toBe(false)
  })

  it('leaves the waits alone without ?cesiumWait=0', () => {
    for (const search of ['', '?cesiumWait=45']) {
      const {L, body, post} = setup(search)
      post()
      expect(body.lockstep).toBe(false)
      expect(body.holdUntil - body.postedAt).toBeCloseTo(L.guestWaitUncorrectedMs, 6)
    }
  })

  it('sends a view no sooner than ?cesiumPace ms after the last one\'s frame landed', () => {
    const {body, posted, post, land} = setup('?cesiumWait=0&cesiumWaitWhile=never&cesiumPace=60000')
    post()
    expect(posted).toHaveLength(1)
    land()
    post()
    expect(posted).toHaveLength(1)
    body.landedAt -= 60000
    post()
    expect(posted).toHaveLength(2)
  })

  it('reads the rule as one of three, warming by default', () => {
    expect(waitWhile(null)).toBe('warming')
    expect(waitWhile('loading')).toBe('loading')
    expect(waitWhile('never')).toBe('never')
    expect(waitWhile('sometimes')).toBe('warming')
  })
})


describe('a guest page\'s loading, for ?perf=1 (#314)', () => {
  it('keeps its last load, the share of statuses with its tiles in, and its frames\' idle and GPU waits', () => {
    const {L, body, post, land} = setup('?cesiumWait=0')
    body.readyAt = 1000
    const status = (tilesLoaded, idleMs, ms) => {
      post()
      const viewId = body.waiting
      land()
      L.guests._onMessage('earth', body, {
        type: 'cesium:status', viewId, tilesLoaded, guest: 6,
        timing: {receivedAt: performance.timeOrigin + body.trip.postedAt + 1, renderMs: 2, cesiumMs: 1.5, postMs: 0.5},
        load: {queue: [3, 0, 1], frames: 7, idleMs, sync: {calls: 4, ms, slowest: 'getProgramParameter'}},
      })
    }
    status(false, 10, 6)
    status(false, 20, 2)
    status(true, 30, 4)
    body.shown = true
    body.fadeStart = 13500
    const [s] = L.guestStats()
    expect(s).toMatchObject({
      name: 'earth', shown: true, shownAfterS: 12.5, tilesLoaded: 0.333, lockstep: true, waitWhile: 'warming',
      paceMs: 0, n: 3, idleMs: {mean: 20, p95: 30}, syncMs: {mean: 4, p95: 6},
      load: {queue: [3, 0, 1], frames: 7, idleMs: 30},
    })
    expect(s.viewsPerS).toBeGreaterThan(0)
  })

  it('reads an older guest page\'s status, without a load, as before', () => {
    const {L, body} = setup('')
    L.guests._onMessage('earth', body, {type: 'cesium:status', tilesLoaded: true, guest: 6})
    const [s] = L.guestStats()
    expect(s.load).toBe(null)
    expect(s.idleMs).toBe(null)
    expect(s.tilesLoaded).toBe(1)
  })

  it('counts views a second from the frames\' landing times', () => {
    expect(viewsPerSecond([])).toBe(null)
    expect(viewsPerSecond([{landed: 0}])).toBe(null)
    expect(viewsPerSecond([{landed: 0}, {landed: 50}, {landed: 100}])).toBe(20)
  })
})
