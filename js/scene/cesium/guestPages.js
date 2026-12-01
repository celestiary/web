/**
 * Cesium's bodies on guest pages of their own (?cesium=iframe;
 * design/CesiumGuest.md): for each, an iframe on the guest page's origin, a
 * NetGL receiver for its frames, the views posted to it and the frames held
 * for its (lockstep), its night lights' part, its messages (the status, the
 * heights asked for), and the round trips' timing.  CesiumLayers loads this
 * on its first guest page (_load), so none of it is in the first load
 * (esbuild/budget.js); it composites the frames as its own.  It imports
 * nothing: what it needs of the first load's modules comes through the
 * layers, or esbuild would split them into chunks shared with this one and
 * the first load would grow.
 */
export default class GuestPages {
  /**
   * @param {object} layers The CesiumLayers
   * @param {number} [version] This page's guest protocol (origins.js
   *   GUEST_VERSION): an older guest page is reported, once
   * @param {string} [search] The page's query (location.search)
   */
  constructor(layers, version = 0, search = typeof location === 'undefined' ? '' : location.search) {
    this.layers = layers
    this.version = version
    const params = new URLSearchParams(search)
    // The waits of lockstep, as CesiumLayers has them before ?cesiumWait:
    // what a frame waits while it never would otherwise (_waitsOf).
    this._lockstepWaits = {corrected: layers.guestWaitMs, uncorrected: layers.guestWaitUncorrectedMs}
    // ?cesiumWait=ms sets both waits (CesiumLayers.guestWaitMs); 0 never
    // waits: each frame is drawn with the guest's last frame in, corrected
    // to the camera, and the next view goes when that one is in (#314).
    // Except while ?cesiumWaitWhile says (waitWhile): by default while the
    // body warms, until its tiles are first in.
    this.waitWhile = waitWhile(params.get('cesiumWaitWhile'))
    // ?cesiumPace=ms: a view goes no sooner than this after the last one's
    // frame landed, so the guest page has that long to itself between
    // frames (for design/CesiumGuest.md's "Never waiting"); 0 by default.
    this.paceMs = guestWait(params.get('cesiumPace')) ?? 0
    const wait = guestWait(params.get('cesiumWait'))
    if (wait !== null) {
      layers.guestWaitMs = wait
      layers.guestWaitUncorrectedMs = wait
    }
    // The last view's id, over every guest page.
    this._viewId = 0
    // postViews' calls: a frame's drain knows whether the view it drains
    // was posted in the same frame (_correction).
    this._tick = 0
    // The last views posted, by id: each one's distance scale, so a late
    // frame's distances decode as encoded (CesiumLayers._frameDistanceScale).
    this._sent = new Map()
    // The last GUEST_STATS_N frames' waits for a guest's (noteWait).
    this._waits = []
    // requestGroundHeight's last request.
    this._heightId = 0
    // The bodies whose guest page failed, on this page since (fallBack).
    this.onPage = new Set()
  }


  /**
   * Before a body's guest page's frames are drained in _compositeBody,
   * where the page renders its own Cesium.  Its night lights' part, when
   * one may come in this drain (asked for this frame, or in the last frame,
   * which a re-run replays), goes to a target of its own
   * (CesiumLayers._replayConfig, beforeFrame), readied here.
   *
   * @param {object} body
   * @param {boolean} unseen The body's shell wasn't drawn: nothing shows
   */
  beforeDrain(body, unseen) {
    body.drainedLights = false
    body.drainedDay = false
    body.lightsReady = !unseen && (body.postedLights || body.lastLights) === true
    if (body.lightsReady) {
      this._prepareLights(this.layers._cesiumTarget())
    }
  }


  /**
   * After the drain: what it had, and whether it was in step, this frame
   * drawn with the guest's frame of this frame's view.
   *
   * A frame that drew nothing (no frame in, and the last can't run again:
   * the receiver never re-runs one that deleted a GL object, as a frame
   * loading tiles does) would leave Cesium's target empty, and with the
   * body's own surface hidden the atmosphere pass drew sky there: white
   * flashes near the ground, about a frame in five while the guest was late
   * (design/CesiumGuest.md, phase 4).  So after a drain whose frame can't
   * run again, its picture is kept (colour and depth), and a frame that
   * drains nothing draws that: what a re-run would have.
   *
   * The same for a drain with the night lights' part and no day frame: a
   * view's two parts are two frame-ends, which can land in two drains when
   * the wait runs out between them, and a re-run of the second re-runs the
   * lights alone.  While the view has lights, the day frame is kept too.
   *
   * @param {object} body
   * @param {boolean} drew Whether the drain replayed a frame
   * @param {boolean} unseen The body's shell wasn't drawn
   */
  afterDrain(body, drew, unseen) {
    body.lastLights = body.drainedLights
    body.steps.drawn++
    if (body.receiver.drainedViews.at(-1) === body.posted) {
      body.steps.inStep++
    }
    const cesiumRT = this.layers._cesiumTarget()
    const kept = `_keptRT_${body.name}`
    if (drew && body.drainedDay !== false) {
      body.kept = !unseen && (!body.receiver.canRerun || body.postedLights === true)
      if (body.kept) {
        this._copy(cesiumRT, this.layers._cesiumTarget(kept))
      }
    } else if (body.kept && !unseen) {
      this._copy(this.layers._cesiumTarget(kept), cesiumRT)
      body.steps.kept = (body.steps.kept ?? 0) + 1
    }
  }


  /**
   * Copy a render target's colour and depth into another of its size and
   * formats (CesiumLayers._cesiumTarget's).
   *
   * @param {object} from
   * @param {object} to
   */
  _copy(from, to) {
    const {renderer} = this.layers.ui
    const gl = renderer.getContext()
    renderer.resetState()
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, renderer.properties.get(from).__webglFramebuffer)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(to).__webglFramebuffer)
    gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height,
        gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    renderer.resetState()
  }


  /**
   * Clear a target's colour to transparent in the middle of a replay (from
   * beforeFrame, _onPart), leaving the GL state the replay set as it was:
   * the draw framebuffer, the colour mask, the scissor, rasterizer discard
   * and the clear colour.  Depth and stencil stay (the shell's stencil; each
   * frame clears its own depth).
   *
   * @param {boolean} lights The lights' target, else Cesium's (the day frame's)
   */
  _clearColor(lights) {
    const target = lights ? this.lightsTarget() : this.layers._cesiumTarget()
    const {renderer} = this.layers.ui
    const gl = renderer.getContext()
    const framebuffer = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)
    const mask = gl.getParameter(gl.COLOR_WRITEMASK)
    const color = gl.getParameter(gl.COLOR_CLEAR_VALUE)
    const scissor = gl.isEnabled(gl.SCISSOR_TEST)
    const discard = gl.isEnabled(gl.RASTERIZER_DISCARD)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(target).__webglFramebuffer)
    gl.colorMask(true, true, true, true)
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.RASTERIZER_DISCARD)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.clearColor(color[0], color[1], color[2], color[3])
    if (discard) {
      gl.enable(gl.RASTERIZER_DISCARD)
    }
    if (scissor) {
      gl.enable(gl.SCISSOR_TEST)
    }
    gl.colorMask(mask[0], mask[1], mask[2], mask[3])
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer)
  }


  /**
   * Add a body's night lights' part, drained with its day frame, into the
   * scene's render, as the page's own (CesiumLayers._drawNightLights).
   *
   * @param {object} sceneRT
   * @param {object} body
   * @param {object} node The body's node
   */
  drawLights(sceneRT, body, node) {
    if (body.drainedLights && body.lightsReady) {
      this.layers._decodeLights(sceneRT, this.lightsTarget(), node, (body.guestVersion ?? 4) >= 4)
    }
  }


  /**
   * The body's Cesium on a page of its own (design/CesiumGuest.md): an
   * iframe on the guest page's origin, a NetGL receiver for its frames,
   * and its status by message.  Ready once the guest's handshake is in.
   *
   * @param {string} name
   */
  async load(name) {
    const L = this.layers
    L.bodies[name] = {status: 'loading'}
    L._publishStatus(name, 'loading')
    let netgl
    try {
      netgl = await import('@pablo-mayrgundter/portal-netgl/core')
    } catch (err) {
      L._fail(name, err)
      return
    }
    const page = L._guestPageUrl(name)
    const iframe = document.createElement('iframe')
    // Laid out at the frame's size, but not seen: the guest's Cesium sizes
    // its canvas from its page (display: none would give it none).  Hidden
    // costs nothing: visible behind the canvas, the M2's guest frames took
    // as long (design/CesiumGuest.md, the split).
    Object.assign(iframe.style, {
      position: 'fixed', left: '0', top: '0', border: '0', visibility: 'hidden', pointerEvents: 'none', zIndex: '-1',
      width: `${L.ui.width}px`, height: `${L.ui.height}px`,
    })
    iframe.src = page.href
    document.body.appendChild(iframe)
    const body = {
      status: 'loading', remote: true, name, iframe, frames: 0, tilesLoaded: false, groundHeight: null,
      waiting: null, posted: null, postedAt: 0, holdUntil: 0, size: null, credits: L._creditsFor(),
      // Frames drawn, those in step with their view, and the guest's
      // round trips (a view posted to its frame in), for design/CesiumGuest.md.
      steps: {drawn: 0, inStep: 0, trips: 0, tripMs: 0},
      // The last GUEST_STATS_N round trips, split (_splitTrip; stats).
      trips: [], trip: null, origin: page.origin,
      // The night lights (_drawNightLights): the guest has them (its
      // status), the receiver routes parts, and this frame's and the last
      // drain's.
      night: false, parts: false, part: null, postedLights: false, lastLights: false, drainedLights: false,
      lightsReady: false,
    }
    L.bodies[name] = body
    const own = () => L.bodies[name] === body
    // A guest page that never answers (blocked, or its site down): Cesium on
    // this page instead (CesiumLayers._fail).
    setTimeout(() => {
      if (L.bodies[name] === body && body.status === 'loading') {
        L._fail(name, new Error(`no answer from ${page.origin} in ${GUEST_READY_MS / 1000} s`))
      }
    }, GUEST_READY_MS)
    const {renderer} = L.ui
    this._netgl = netgl
    body.receiver = netgl.makeNetGLHostReceiver({
      gl: renderer.getContext(),
      // Pinned to the guest page's origin: the receiver may hand it a port.
      transport: netgl.iframeTransport(iframe, {origin: page.origin}),
      wire: 2,
      replay: L._replayConfig(() => body.size, body),
      // A late frame composed for this frame's camera: Cesium names the
      // targets it draws its scene into and the view and projection it drew
      // with (portal-netgl 0.6.10, cesiumFrameEnd), and its patch exempts
      // its copies and opts its log depth in (CESIUM.md, patching Cesium).
      reproject: L.guestReproject ? {
        targets: 'named',
        correction: (viewId, end) => this._correction(netgl, body, viewId, end),
      } : undefined,
      // Each part to its target (_replayConfig): the day frame to
      // _cesiumRT, the lights to _lightsRT.  Called only from 0.6.8 on,
      // which is how the lights know they can be asked for.
      beforeFrame: (end) => this._onPart(body, end),
      onReady: () => {
        if (own() && body.status === 'loading') {
          body.readyAt = performance.now()
          body.status = 'ready'
          L._publishStatus(name, 'ready')
        }
      },
      onControl: (msg) => own() && this._onMessage(name, body, msg),
      onError: (err) => console.warn('[cesium layer] replay error:', err),
    })
    body.receiver.onFrame((end) => own() && this._onFrame(body, end))
  }


  /**
   * A body whose guest page failed, or never answered (load): Cesium on
   * this page for it instead, from the next frame, which loads it
   * (CesiumLayers.beforeRender, _load).  Once a body; a failure on this page
   * is an error, as before (CesiumLayers._fail).
   *
   * @param {string} name
   * @param {Error} err
   * @returns {boolean} Whether it fell back
   */
  fallBack(name, err) {
    const L = this.layers
    const body = L.bodies[name]
    if (!(body?.remote || body?.guest) || this.onPage.has(name)) {
      return false
    }
    console.warn(`[cesium layer] ${name}'s guest page failed; Cesium on this page instead`, err)
    this.onPage.add(name)
    if (name === 'earth') {
      L._freeNewYork()
    }
    body.credits?.remove()
    body.iframe?.remove()
    body.receiver?.stop?.()
    delete L.bodies[name]
    L._publishStatus(name, 'loading')
    if (L.active.some((a) => a.name === name)) {
      L._restore()
      L.active = L.active.filter((a) => a.name !== name)
      L._activeKey = null
    }
    return true
  }


  /**
   * Send this frame's view to each body drawn by a guest page, one view in
   * flight a body: the frame then waits for the guest's frame of it
   * (awaiting).  A body whose last view is still out gets none, and
   * its last frame is drawn again.
   *
   * @param {Array<{name: string, node: object}>} drawn This frame's active and warming bodies
   */
  postViews(drawn) {
    this._tick++
    const L = this.layers
    const now = performance.now()
    const remote = drawn.filter(({name}) => L.bodies[name]?.remote && L.bodies[name].status === 'ready' &&
      L.bodies[name].waiting === null && !(now < (L.bodies[name].landedAt ?? -Infinity) + this.paceMs))
    if (remote.length === 0) {
      return
    }
    // The bodies' matrices as the render will have them.
    L.ui.scene?.updateMatrixWorld?.()
    for (const {name, node} of remote) {
      const body = L.bodies[name]
      const view = L._guestViewOf(name, node)
      // Earth's sea ice (_seaIceView): here, in this chunk, not the first load.
      if (name === 'earth') {
        view.seaIce = this._seaIceView(node)
      }
      const [width, height] = view.size
      if (body.iframe.style.width !== `${width}px` || body.iframe.style.height !== `${height}px`) {
        body.iframe.style.width = `${width}px`
        body.iframe.style.height = `${height}px`
      }
      body.heightM = view.heightM
      body.distanceScale = view.distanceScale
      body.size = view.size
      // Its night lights too, as a second part of the frame, where they can
      // show: when the guest has them (its status's `night`) and the
      // receiver routes parts (portal-netgl 0.6.8's beforeFrame, seen
      // called).
      body.nightInView = body.parts === true && L._nightInView(body, name, node, view)
      body.postedLights = L._lightsShow(body)
      const viewId = ++this._viewId
      body.waiting = viewId
      body.posted = viewId
      body.postedTick = this._tick
      this._sent.set(viewId, {distanceScale: view.distanceScale})
      if (this._sent.size > SENT_VIEWS_KEPT) {
        this._sent.delete(this._sent.keys().next().value)
      }
      body.postedAt = performance.now()
      // Short when a late frame can be corrected to the camera; else as
      // long as before the correction, or it's drawn where it was.
      body.node = node
      const waits = this._waitsOf(body)
      body.holdUntil = body.postedAt + (this._correctable(body) ? waits.corrected : waits.uncorrected)
      // New York, drawn by the guest page's Cesium: the switch.
      const nyc = name === 'earth' ? L.newYork.enabled : undefined
      body.receiver.post({type: 'cesium:view', viewId, view, lights: body.postedLights, nyc})
    }
  }


  /**
   * How long a frame waits for a body's guest page's frame of its view:
   * CesiumLayers' waits (?cesiumWait); but with those 0, never waiting,
   * lockstep's while `waitWhile` says (#314).  Never waiting, a frame never
   * stops for the guest's, so this page draws at its own rate, the guest
   * draws a frame per round trip, and both are busy all the time: on the
   * maintainer's M2 at 377 m over Australia with ion's terrain, the guest's
   * frames took 48 ms (11 with the wait), it drew 12 a second, and Earth's
   * tiles never read loaded, so the body stayed warming and Cesium's ground
   * never came on (design/CesiumGuest.md, "Never waiting").  With the wait
   * the same view came on.  So by default ('warming') a body waits until its
   * tiles are first in, as with the wait, and never after; 'loading' waits
   * whenever its guest's tiles are loading; 'never' never waits, as before.
   *
   * @param {object} body
   * @returns {{corrected: number, uncorrected: number}} ms, for a frame whose
   *   last could be corrected to the camera, and one whose couldn't
   */
  _waitsOf(body) {
    const L = this.layers
    const never = L.guestWaitMs === 0 && L.guestWaitUncorrectedMs === 0
    body.lockstep = never && (this.waitWhile === 'loading' ? !(body.shown && body.tilesLoaded) :
      this.waitWhile === 'warming' && !body.shown)
    return body.lockstep ? this._lockstepWaits : {corrected: L.guestWaitMs, uncorrected: L.guestWaitUncorrectedMs}
  }


  /**
   * Cesium's own depth for a body's last day frame, exact
   * (CesiumLayers._decodeInto; design/NewYorkPeer.md): the depth texture
   * its scene drew, which the guest page names by id in its status
   * (`depthTexture`) and the replay made in this page's context
   * (portal-netgl 0.6.12 `replay.handleOf`), and the near and far of the
   * frame's one frustum, from its frame-end's projection (lastView), which
   * its log depth was written with.  The texture is a named screen target's,
   * so a late frame's is already corrected to this frame's camera
   * (CESIUM.md, patching Cesium).  Null with no id (a guest page before
   * GUEST_VERSION 7), no projection (a frame of several frusta), or an id
   * the replay doesn't know: the decode takes the alpha's distance then.
   *
   * @param {object} body
   * @returns {?{texture: object, near: number, logRange: number}} The
   *   texture (a WebGLTexture here), near in metres, log2(far − near + 1)
   */
  depthOf(body) {
    const p = body.lastView?.projectionMatrix
    const texture = Number.isFinite(body.depthTexture) ? body.receiver?.replay?.handleOf?.(body.depthTexture) : null
    if (!texture || !p) {
      return null
    }
    // A perspective projection's z row, column-major: p10 = −(f + n)/(f − n),
    // p14 = −2fn/(f − n).
    const near = p[14] / (p[10] - 1)
    const far = p[14] / (p[10] + 1)
    return near > 0 && far > near ? {texture, near, logRange: Math.log2(far - near + 1)} : null
  }


  /**
   * Earth's sea ice for its guest page (cesium-guest/seaIce.js; CESIUM.md,
   * "Sea ice"): the day this page's map shows, which the guest page fetches
   * from GIBS itself and draws as this page's Cesium does, and whether it's
   * shown (the 'W' setting).  The day, not the map's bytes: 41 KB of tiles
   * from GIBS against 820 KB a day across the wire.  This page's map holds
   * its day while the date runs or steps (SeaIceMap.update), so the guest's
   * does too.
   *
   * @param {object} node Earth's rotating node
   * @returns {?{day: ?string, on: boolean}} Null for a body with no sea ice;
   *   the day is null until this page's map has one
   */
  _seaIceView(node) {
    if (!node.seaIce) {
      return null
    }
    const map = node.seaIce.userData.map
    return {
      day: map?.status.date ?? null,
      // While the host draws the atlas's frame (the clock stepping), its time:
      // the guest blends the same frames from the same files.
      atlas: map && map.current === map.atlasTexture ? map.status.atlas?.ms ?? null : null,
      on: this.layers.ui.sceneManager?.seaIceShown?.() ?? true,
    }
  }


  /**
   * @returns {boolean} Whether this frame waits for a guest page's frame of
   *   its view (ThreeUi.renderLoop): one is in flight, and not for longer
   *   than guestWaitMs
   */
  awaiting() {
    const now = performance.now()
    for (const body of Object.values(this.layers.bodies)) {
      if (body.remote && body.waiting !== null && now < body.holdUntil) {
        return true
      }
    }
    return false
  }


  /**
   * A guest page's frame is in (the receiver's onFrame): when it's its
   * view's last part (the lights, when they were asked for), the view has
   * landed, and a frame held for it is drawn.
   *
   * @param {object} body
   * @param {object} end Its frame-end
   */
  _onFrame(body, end) {
    if (isLights(end) !== (body.postedLights === true)) {
      return
    }
    body.frames++
    if (end.viewId === undefined || end.viewId === body.waiting) {
      const landed = performance.now()
      body.landedAt = landed
      body.steps.trips++
      body.steps.tripMs += landed - body.postedAt
      // Split when the frame's status (its timing) follows it in.
      // When this page went idle waiting for it (ThreeUi._heldAt), if the
      // frame was held: before that, a frame already in waits for this
      // page's own work, not for the way back (#313).
      const ui = this.layers.ui
      body.trip = {viewId: body.waiting, postedAt: body.postedAt, landed, heldAt: ui._frameHeld ? ui._heldAt : null}
      body.waiting = null
      this.layers.ui.resumeFrame?.()
    }
  }


  /**
   * Before each of a guest page's frames replays (the receiver's
   * beforeFrame, portal-netgl 0.6.8): which part it is, so _replayConfig
   * sends it to its target.  Its being called at all says the receiver
   * routes parts, and so that the lights can be asked for.
   *
   * @param {object} body
   * @param {object} end Its frame-end
   */
  _onPart(body, end) {
    body.parts = true
    // A second frame's part in one drain (a late frame and the next, landed
    // together): its picture replaces the first's.  Its screen is cleared
    // only of depth and blended over (_replayConfig), so without this the
    // second lay over the first, the ground's light and its distances (the
    // alpha) doubled: a frame of bright ground after each late one, with
    // ?cesium=iframe only (the page's own Cesium drains one frame).
    if (isLights(end) ? body.drainedLights : body.drainedDay) {
      this._clearColor(isLights(end))
    }
    // What it carries for the correction, for the checks.
    body.lastEnd = {view: Boolean(end.viewMatrix), screenTargets: end.screenTargets?.length ?? null}
    // The last day frame's view and projection, or none: what a late
    // frame's wait asks (_correctable).
    if (!isLights(end)) {
      body.lastView = end.viewMatrix && end.projectionMatrix ?
        {viewMatrix: end.viewMatrix, projectionMatrix: end.projectionMatrix} : null
    }
    // Lights parts by one name (the guest page's 'emission', RFC 0002
    // §6.3; 'lights' before GUEST_VERSION 3).
    body.part = isLights(end) ? 'emission' : end.part ?? null
    if (isLights(end)) {
      body.drainedLights = true
    } else {
      body.drainedDay = true
      // The view the day frame was drawn for: its distances' scale.
      body.drainedView = this._sent.get(end.viewId) ?? null
    }
  }


  /**
   * The correction for a guest page's frame drawn for `viewId` (the
   * receiver's reproject.correction): from the view and projection it drew
   * with (its frame-end) to Cesium's view for this frame's camera
   * (CesiumLayers._ecefViewMatrix).  None for a frame of the view posted
   * this frame, which is the camera's (on time, drawn exactly as it came),
   * or one without them (several frusta, an older guest page).
   *
   * @param {object} netgl portal-netgl
   * @param {object} body
   * @param {?number} viewId
   * @param {object} end Its frame-end
   * @returns {?Array<number>}
   */
  _correction(netgl, body, viewId, end) {
    if (!this.layers.guestReproject || !body.node) {
      return null
    }
    if (viewId === body.posted && body.postedTick === this._tick) {
      return null
    }
    if (!end.viewMatrix || !end.projectionMatrix) {
      // Late, and nothing to correct it from: several frusta, or an older
      // guest page.
      body.uncorrectable = (body.uncorrectable ?? 0) + 1
      return null
    }
    const correction = this._toCamera(netgl, body, end)
    if (!correction) {
      body.refused = (body.refused ?? 0) + 1
      return null
    }
    body.corrected = (body.corrected ?? 0) + 1
    return correction
  }


  /**
   * The correction from a frame's view and projection to this frame's
   * camera, or null where the shader couldn't carry it.  It applies it in
   * float32, and a move t is scaled by about t / (2 near) in its columns
   * for z and w (Cesium's near is 0.1 m low down), which then cancel: a
   * 100 m move is 500, well under a pixel; 100 km is 6e5, and garbage.
   *
   * @param {object} netgl portal-netgl
   * @param {object} body
   * @param {{viewMatrix: Array<number>, projectionMatrix: Array<number>}} from
   * @returns {?Array<number>}
   */
  _toCamera(netgl, body, from) {
    const viewMatrix = this.layers._ecefViewMatrix(body.name, body.node)
    const projectionMatrix = this.layers._ecefProjection(from.projectionMatrix)
    const correction = netgl.reprojection(from, {viewMatrix, projectionMatrix})
    body.lastCorrection = {from: from.viewMatrix, projection: from.projectionMatrix, to: viewMatrix, correction}
    return correction && correction.every((x) => Math.abs(x) < MAX_CORRECTION) ? correction : null
  }


  /**
   * Whether a body's last frame could be composed for this frame's camera
   * (_toCamera), if this frame's is late: what the wait for it hangs on.
   *
   * @param {object} body
   * @returns {boolean}
   */
  _correctable(body) {
    const end = body.lastView
    return Boolean(this.layers.guestReproject && this._netgl && body.node && end &&
      this._toCamera(this._netgl, body, end))
  }


  /**
   * A guest page's own messages: its status after each frame, or its
   * failure.
   *
   * @param {string} name
   * @param {object} body
   * @param {object} msg
   */
  _onMessage(name, body, msg) {
    if (msg?.type === 'cesium:status') {
      // Its protocol: what its frames hold (CesiumLayers frameEncoding).
      body.guestVersion = msg.guest ?? 1
      if (!body.versionSaid && (msg.guest ?? 1) < this.version) {
        // An older guest page leaves out what it doesn't know, silently.
        body.versionSaid = true
        console.warn(`[cesium layer] ${name}'s guest page (${body.iframe?.src ?? 'unknown'}) speaks protocol ` +
          `${msg.guest ?? 1}, this page ${this.version}: no night lights, New York or landing heights from it`)
      }
      this._splitTrip(body, msg)
      body.tilesLoaded = msg.tilesLoaded === true
      // What it's loading and what its frame waited on (cesium-guest/load.js),
      // and whether its tiles read loaded, over the last statuses (stats).
      body.load = msg.load ?? null
      body.loadedRuns ??= []
      body.loadedRuns.push(body.tilesLoaded)
      if (body.loadedRuns.length > GUEST_STATS_N) {
        body.loadedRuns.shift()
      }
      // The depth texture its scene drew, by the recorder's id (depthOf).
      body.depthTexture = Number.isFinite(msg.depthTexture) ? msg.depthTexture : null
      body.groundHeight = Number.isFinite(msg.groundHeight) ? msg.groundHeight : null
      // Its night lights' layer, and that their frame works.
      body.night = msg.night === true
      // Its city's state, for the layers control (_publishNewYork); none
      // while the switch is off here, until the guest has freed it.
      if (name === 'earth' && 'newYork' in msg) {
        this.layers._newYork = msg.newYork && this.layers.newYork.enabled ?
          {status: msg.newYork, remote: true, step: msg.newYorkStep ?? null} : null
      }
      if (msg.credits) {
        this.layers._showGuestCredits(body, msg.credits)
      }
    } else if (msg?.type === 'cesium:height') {
      // The answer to a requestGroundHeight.
      const answer = body.heights?.get(msg.id)
      if (answer) {
        body.heights.delete(msg.id)
        answer(Number.isFinite(msg.height) ? msg.height : null)
      }
    } else if (msg?.type === 'cesium:error') {
      this.layers._fail(name, new Error(`the Cesium guest page failed: ${String(msg.message).slice(0, 300)}`))
    }
  }


  /**
   * Split a guest frame's round trip by the timing its status carries: the
   * view's way to the guest, the guest's frame, and the frame's way back.
   * Wall-clock times on both sides (timeOrigin + now: one clock in one
   * browser).
   *
   * @param {object} body
   * @param {object} msg A `cesium:status`
   */
  _splitTrip(body, msg) {
    const {trip} = body
    const t = msg.timing
    if (!trip || msg.viewId !== trip.viewId || !Number.isFinite(t?.receivedAt) || !Number.isFinite(t?.renderMs)) {
      return
    }
    body.trip = null
    const origin = performance.timeOrigin
    const toGuestMs = t.receivedAt - (origin + trip.postedAt)
    const guestDone = t.receivedAt + t.renderMs
    const backMs = (origin + trip.landed) - guestDone
    // The way back split (#313): the time the frame, posted, waited for this
    // page to finish its own frame's work (its scene) and go idle, and the
    // rest (the clone across, the receiver's dispatch and decode).
    const hostBusyMs = !Number.isFinite(trip.heldAt) ? null : Math.max(0, Math.min(backMs, (origin + trip.heldAt) - guestDone))
    const load = msg.load
    body.trips.push({tripMs: trip.landed - trip.postedAt, toGuestMs, guestMs: t.renderMs, backMs, hostBusyMs,
      landed: trip.landed,
      // The guest's time between frames, and its frame's GL calls that waited
      // on the GPU process (#314; cesium-guest/load.js).
      idleMs: Number.isFinite(load?.idleMs) ? load.idleMs : null,
      syncMs: Number.isFinite(load?.sync?.ms) ? load.sync.ms : null,
      // The guest's frame split (#312): Cesium's render with its recording,
      // and the frame-ends' posts.
      cesiumMs: Number.isFinite(t.cesiumMs) ? t.cesiumMs : null, postMs: Number.isFinite(t.postMs) ? t.postMs : null})
    if (body.trips.length > GUEST_STATS_N) {
      body.trips.shift()
    }
  }


  /**
   * Note how long a frame waited for its guests' (ThreeUi._drawFrame).
   *
   * @param {number} ms
   */
  noteWait(ms) {
    this._waits.push(ms)
    if (this._waits.length > GUEST_STATS_N) {
      this._waits.shift()
    }
  }


  /**
   * The guest pages' timing for ?perf=1's snapshot (perf.js): per body, over
   * the last GUEST_STATS_N round trips, the trip, the view's way in, the
   * guest's frame and the way back, mean and p95; and the frames' waits.
   *
   * @returns {Array<object>} Empty with no guest page
   */
  stats() {
    const stat = (xs) => {
      if (xs.length === 0) {
        return null
      }
      const sorted = [...xs].sort((a, b) => a - b)
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length
      return {mean: +mean.toFixed(2), p95: +sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))].toFixed(2)}
    }
    const measured = (xs) => xs.filter((x) => x !== null && x !== undefined)
    return Object.entries(this.layers.bodies).filter(([, b]) => b.remote).map(([name, b]) => ({
      name,
      origin: b.origin,
      frames: b.frames,
      // Whether Cesium's ground is on (CesiumLayers.beforeRender), and how
      // long after the guest page was ready it came on; the share of the
      // last statuses whose tiles read loaded (#314).
      shown: b.shown === true,
      shownAfterS: Number.isFinite(b.fadeStart) && Number.isFinite(b.readyAt) ? +((b.fadeStart - b.readyAt) / 1000).toFixed(1) : null,
      tilesLoaded: b.loadedRuns?.length ? +(b.loadedRuns.filter(Boolean).length / b.loadedRuns.length).toFixed(3) : null,
      // The waiting: ?cesiumWait=0's lockstep now (_waitsOf), its rule, the pace.
      lockstep: b.lockstep === true,
      waitWhile: this.waitWhile,
      paceMs: this.paceMs,
      // The guest's frames a second, over the trips summarised.
      viewsPerS: viewsPerSecond(b.trips),
      inStep: b.steps.drawn ? +(b.steps.inStep / b.steps.drawn).toFixed(3) : null,
      n: b.trips.length,
      tripMs: stat(b.trips.map((x) => x.tripMs)),
      toGuestMs: stat(b.trips.map((x) => x.toGuestMs)),
      guestMs: stat(b.trips.map((x) => x.guestMs)),
      backMs: stat(b.trips.map((x) => x.backMs)),
      // The guest's frame split (#312) and the way back's (#313), where
      // measured: Cesium's render and recording, the batch's post; the
      // time a frame that was in waited for this page's own work.
      cesiumMs: stat(b.trips.map((x) => x.cesiumMs).filter((x) => x !== null && x !== undefined)),
      postMs: stat(b.trips.map((x) => x.postMs).filter((x) => x !== null && x !== undefined)),
      hostBusyMs: stat(b.trips.map((x) => x.hostBusyMs).filter((x) => x !== null && x !== undefined)),
      // The guest's own: its time between frames, and its GL calls' waits
      // on the GPU process, a frame (cesium-guest/load.js; #314).
      idleMs: stat(measured(b.trips.map((x) => x.idleMs))),
      syncMs: stat(measured(b.trips.map((x) => x.syncMs))),
      // What it was loading after its last frame (load.js loadOf).
      load: b.load ?? null,
      waitMs: stat(this._waits),
      // Frames composed for a camera other than their view's (_correction),
      // and the replay's corrected draws.
      corrected: b.corrected ?? 0,
      refused: b.refused ?? 0,
      uncorrectable: b.uncorrectable ?? 0,
      correctedDraws: b.receiver?.replay?.reprojectStats?.correctedDraws ?? 0,
    }))
  }


  /**
   * The terrain's height at a place, from a guest page: groundHeightAt's
   * answer for a body whose Cesium is on one, which it gives by message.
   * Null, at once, where no active body is on a guest page, and after
   * GROUND_REPLY_MS without an answer.
   *
   * @param {object} node A body's rotating node
   * @param {number} lat Degrees
   * @param {number} lng Degrees, east-positive
   * @returns {Promise<number|null>} Metres over the sphere, as groundHeightAt
   */
  requestGroundHeight(node, lat, lng) {
    const a = this.layers.active.find((x) => x.node === node)
    const body = a && this.layers.bodies[a.name]
    if (!body?.remote || body.status !== 'ready') {
      return Promise.resolve(null)
    }
    const id = ++this._heightId
    body.heights ??= new Map()
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        body.heights.delete(id)
        resolve(null)
      }, GROUND_REPLY_MS)
      body.heights.set(id, (height) => {
        clearTimeout(timer)
        resolve(height)
      })
      body.receiver.post({type: 'cesium:height', id, lat, lng, radius: node.props.radius.scalar})
    })
  }


  /**
   * A guest page's night lights' target (_drawNightLights): as _cesiumRT,
   * its size, its depth and stencil.
   *
   * @returns {object}
   */
  lightsTarget() {
    return this.layers._cesiumTarget('_lightsRT')
  }


  /**
   * Ready the lights' target for a guest page's lights part, as the page
   * readies _cesiumRT for its own (_drawNightLights): cleared to
   * transparent, with the shell's stencil (drawn into _cesiumRT this frame)
   * and the depth.  _cesiumRT stays bound.
   *
   * @param {object} cesiumRT
   */
  _prepareLights(cesiumRT) {
    const {renderer} = this.layers.ui
    const lightsRT = this.lightsTarget()
    this.layers._blitDepth(cesiumRT, lightsRT, true)
    renderer.setRenderTarget(lightsRT)
    renderer.getClearColor(this.layers._clearColor)
    const clearAlpha = renderer.getClearAlpha()
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, false, false)
    renderer.setClearColor(this.layers._clearColor, clearAlpha)
    renderer.setRenderTarget(cesiumRT)
  }
}


/**
 * @param {?string} param ?cesiumWaitWhile's value
 * @returns {string} When a frame waits with ?cesiumWait=0 (GuestPages._waitsOf):
 *   'warming' (the default), 'loading' or 'never'
 */
export function waitWhile(param) {
  return ['loading', 'never'].includes(param) ? param : 'warming'
}


/**
 * @param {Array<{landed: number}>} trips
 * @returns {?number} Round trips a second over them, or null for under two
 */
export function viewsPerSecond(trips) {
  if (trips.length < 2) {
    return null
  }
  const span = trips.at(-1).landed - trips[0].landed
  return span > 0 ? +(((trips.length - 1) * 1000) / span).toFixed(1) : null
}


/**
 * @param {?string} param ?cesiumWait's value
 * @returns {?number} The wait it asks for, ms, 0 included; null when none
 *   or not a number of ms (the defaults then)
 */
export function guestWait(param) {
  if (param === null || param === undefined || param.trim() === '') {
    return null
  }
  const ms = Number(param)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}


// How long a guest page has to answer (netgl:ready) before its body falls
// back to Cesium on this page, ms: the guest loads Cesium as this page would.
const GUEST_READY_MS = 45000


// How many round trips, and waits, stats summarises.
const GUEST_STATS_N = 240
// How long requestGroundHeight waits for a guest page's answer, ms.
const GROUND_REPLY_MS = 1000


// Views remembered for their eyes and scales (_sent): several round trips'.
const SENT_VIEWS_KEPT = 64


// The largest entry of a correction the shader is given (_correction).
const MAX_CORRECTION = 1e4


/**
 * @param {object} end A frame-end
 * @returns {boolean} Whether it ends a night lights part: 'emission', or
 *   'lights' from a guest page before GUEST_VERSION 3
 */
function isLights(end) {
  return end.part === 'emission' || end.part === 'lights'
}
