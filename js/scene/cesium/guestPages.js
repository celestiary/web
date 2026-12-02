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
   */
  constructor(layers, version = 0) {
    this.layers = layers
    this.version = version
    const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
    // ?cesiumWait=ms sets both waits (CesiumLayers.guestWaitMs); 0 never
    // waits: each frame is drawn with the guest's last frame in, corrected
    // to the camera, and the next view goes when that one is in (#314).
    const wait = guestWait(params.get('cesiumWait'))
    if (wait !== null) {
      layers.guestWaitMs = wait
      layers.guestWaitUncorrectedMs = wait
    }
    // How much wider than the camera's a field the guest's Cesium draws
    // (overscan): ?cesiumOverscan=k, or OVERSCAN_NO_WAIT when it never
    // waits; null for the default.
    this.overscanParam = guestOverscan(params.get('cesiumOverscan'))
    // The guest's Cesium's near plane, as a share of the camera's height
    // over the highest ground (nearShare): ?cesiumNear=s, 0 for Cesium's
    // own; null for the default (NEAR_SHARE).
    this.nearParam = guestNear(params.get('cesiumNear'))
    // The frame scales of the views posted overscanned, by id (postViews,
    // _correction): the last OVERSCAN_VIEWS_N.
    this._overscanned = new Map()
    // When a body's layer comes on (tilesDrawable): by default once nothing
    // in view is a hole, the finer tiles and ion's detail coming in after
    // (on the M2 at 377 m, at once, where waiting for the detail took ~50 s);
    // ?cesiumShow=refined once most of what's drawn is at its level too;
    // ?cesiumShow=loaded once every tile is in, as before.
    this.show = params.get('cesiumShow')
    // The wire the guest pages may agree on: 3 (portal-netgl 0.7.0), a
    // frame's batch as one transferred buffer, where 2 structured-cloned
    // thousands of call objects (5 ms out and 6 back a frame on the M2 at
    // 377 m); ?cesiumWire=2 holds it at 2, to compare.  An older guest page
    // agrees on 2 by itself.
    this.wire = params.get('cesiumWire') === '2' ? 2 : 3
    // The last view's id, over every guest page.
    this._viewId = 0
    // postViews' calls: a frame's drain knows whether the view it drains
    // was posted in the same frame (_correction).
    this._tick = 0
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
   * The same for a drain with the night lights' part and no day frame,
   * from a guest page before GUEST_VERSION 8: a view's two parts are two
   * frame-ends, which could land in two drains when the wait ran out
   * between them, and a re-run of the second re-ran the lights alone.
   * While the view has lights, such a page's day frame is kept too.  From
   * 8 the day frame's frame-end says the lights follow (`continues`), and
   * the receiver drains the two together and re-runs them together.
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
      body.kept = !unseen && (!body.receiver.canRerun ||
        (body.postedLights === true && (body.guestVersion ?? 1) < 8))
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
      wire: this.wire,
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
    const remote = drawn.filter(({name}) => L.bodies[name]?.remote && L.bodies[name].status === 'ready' &&
      L.bodies[name].waiting === null)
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
      body.size = view.size
      // Its night lights too, as a second part of the frame, where they can
      // show: when the guest has them (its status's `night`) and the
      // receiver routes parts (portal-netgl 0.6.8's beforeFrame, seen
      // called).
      body.nightInView = body.parts === true && L._nightInView(body, name, node, view)
      body.postedLights = L._lightsShow(body)
      const viewId = ++this._viewId
      this._overscan(view, viewId)
      view.nearShare = this.nearShare() || null
      body.waiting = viewId
      body.posted = viewId
      body.postedTick = this._tick
      body.postedAt = performance.now()
      // Short when a late frame can be corrected to the camera; else as
      // long as before the correction, or it's drawn where it was.
      body.node = node
      body.holdUntil = body.postedAt + (this._correctable(body) ? L.guestWaitMs : L.guestWaitUncorrectedMs)
      // New York, drawn by the guest page's Cesium: the switch.
      const nyc = name === 'earth' ? L.newYork.enabled : undefined
      body.receiver.post({type: 'cesium:view', viewId, view, lights: body.postedLights, nyc})
    }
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
   * the replay doesn't know: the ground sphere's depth serves then
   * (CesiumLayers._terrainDepth).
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
    // A frame drawn overscanned (_overscan) is never drawn as it came: on
    // time it still needs its field taken back to the camera's.
    const scales = this._overscanned.get(viewId) ?? null
    const onTime = viewId === body.posted && body.postedTick === this._tick
    if (onTime && !scales) {
      return null
    }
    if (!end.viewMatrix || !end.projectionMatrix) {
      // Late, and nothing to correct it from: several frusta, or an older
      // guest page.  Overscanned, its field at least is the camera's.
      if (!onTime) {
        body.uncorrectable = (body.uncorrectable ?? 0) + 1
      }
      return scales && this._rescale(scales)
    }
    const correction = this._toCamera(netgl, body, end)
    if (!correction) {
      if (!onTime) {
        body.refused = (body.refused ?? 0) + 1
      }
      return scales && this._rescale(scales)
    }
    if (!onTime) {
      body.corrected = (body.corrected ?? 0) + 1
    }
    return correction
  }


  /**
   * How much wider a field than the camera's each guest page's Cesium
   * draws, as a factor on the tangent of its half-angles (overscan;
   * design/CesiumGuest.md, phase 2): ?cesiumOverscan, or OVERSCAN_NO_WAIT
   * when frames never wait (?cesiumWait=0), where every frame is late.  A
   * late frame corrected to the camera is exact where Cesium drew
   * (design/CesiumGuest.md, "late frames, measured"), but Cesium culled its
   * tiles to the field it was drawn for: a turn since uncovers a strip at
   * the leading edge with no ground in it, which the next frame fills.
   * Drawn wider, the strip is in the frame.  1 (none) without the
   * correction, which takes the field back to the camera's.
   *
   * @returns {number} 1 or more
   */
  overscan() {
    if (!this.layers.guestReproject) {
      return 1
    }
    return this.overscanParam ?? (this.layers.guestWaitMs === 0 ? OVERSCAN_NO_WAIT : 1)
  }


  /**
   * The guest's Cesium's near plane, as a share of the camera's height over
   * the body's highest ground (cesiumBody.js applyNear), or 0 for Cesium's
   * own, 0.1 m at any height: ?cesiumNear, or NEAR_SHARE.  A late
   * frame's correction rebuilds its vertices from their clip coordinates,
   * whose depth carries a move to about float32 × distance / (2 near): with
   * Cesium's 0.1 m, zooming out of the atmosphere and back moved the camera
   * past that (refused) or, from high up, split Cesium's frame into several
   * frusta (uncorrectable), and the frame was drawn where it had been
   * (design/CesiumGuest.md, "Zooming out and back").  First only when
   * frames never wait (?cesiumWait=0), where every frame is late; then
   * whenever a frame waits too (#409's follow-up), since a fast zoom or a
   * shake outruns the wait, and its late frames were drawn where they had
   * been there as well: the atmosphere, drawn at the camera over Cesium's
   * depth, flickered.  0 without the correction.
   *
   * @returns {number} 0 or more
   */
  nearShare() {
    if (!this.layers.guestReproject) {
      return 0
    }
    return this.nearParam ?? NEAR_SHARE
  }


  /**
   * Widen a view to be posted by overscan(), and note the frame's scales
   * for its correction (_correction): its field's tangents times the
   * factor, and its detail over it, so Cesium picks tiles for the pixels it
   * is composed at (its screen-space error is per unit of the field's
   * tangent).  The frame is composed at the camera's field: the
   * correction's projection is the camera's (CesiumLayers._ecefProjection),
   * and a frame drawn on time, or one it can't correct, gets the scale
   * alone (_rescale), which is exact for any frustum.
   *
   * @param {object} view CesiumLayers._viewOf's, posted
   * @param {number} viewId
   */
  _overscan(view, viewId) {
    const k = this.overscan()
    if (!(k > 1) || !Number.isFinite(view.fov) || !view.size) {
      return
    }
    view.fov = 2 * Math.atan(k * Math.tan(view.fov / 2))
    view.detail = (view.detail ?? 1) / k
    // The frame's projection's scales: Cesium's fov spans the wider side.
    const aspect = view.size[0] / Math.max(1, view.size[1])
    const tanY = Math.tan(view.fov / 2) / Math.max(1, aspect)
    this._overscanned.set(viewId, {x: 1 / (tanY * aspect), y: 1 / tanY})
    if (this._overscanned.size > OVERSCAN_VIEWS_N) {
      this._overscanned.delete(this._overscanned.keys().next().value)
    }
  }


  /**
   * The correction that takes an overscanned frame's field to the
   * camera's and nothing else: a scale of clip x and y, which leaves its
   * depth as Cesium wrote it, for any near and far (several frusta too).
   *
   * @param {{x: number, y: number}} scales The frame's projection's
   * @returns {Array<number>}
   */
  _rescale({x, y}) {
    const p = this.layers._ecefProjection(IDENTITY)
    return [p[0] / x, 0, 0, 0, 0, p[5] / y, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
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
      // When its layer may come on (this.show, tilesDrawable); a guest
      // before it sends no noHoles, and waits for every tile.
      body.drawable = body.tilesLoaded || (this.show !== 'loaded' && msg[this.show === 'refined' ? 'drawable' : 'noHoles'] === true)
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
    body.trips.push({tripMs: trip.landed - trip.postedAt, toGuestMs, guestMs: t.renderMs, backMs, hostBusyMs,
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
    return Object.entries(this.layers.bodies).filter(([, b]) => b.remote).map(([name, b]) => ({
      name,
      origin: b.origin,
      frames: b.frames,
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
      waitMs: stat(this._waits),
      // Frames composed for a camera other than their view's (_correction),
      // and the replay's corrected draws.
      corrected: b.corrected ?? 0,
      refused: b.refused ?? 0,
      uncorrectable: b.uncorrectable ?? 0,
      correctedDraws: b.receiver?.replay?.reprojectStats?.correctedDraws ?? 0,
      // Frames that drew a kept picture, not re-corrected (afterDrain), and
      // the field drawn wider than the camera's (overscan).
      kept: b.steps.kept ?? 0,
      overscan: this.overscan(),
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


// The largest entry of a correction the shader is given (_correction).
const MAX_CORRECTION = 1e4


/**
 * @param {?string} param ?cesiumOverscan's value
 * @returns {?number} The overscan it asks for, 1 (none) or more; null when
 *   none or not a number (the default then: GuestPages.overscan)
 */
export function guestOverscan(param) {
  if (param === null || param === undefined || param.trim() === '') {
    return null
  }
  const k = Number(param)
  return Number.isFinite(k) && k >= 1 && k <= OVERSCAN_MAX ? k : null
}


/**
 * @param {?string} param ?cesiumNear's value
 * @returns {?number} The near plane's share of the height over the highest
 *   ground it asks for, 0 (Cesium's own) to 1; null when none or not a number
 *   (the default then: GuestPages.nearShare)
 */
export function guestNear(param) {
  if (param === null || param === undefined || param.trim() === '') {
    return null
  }
  const s = Number(param)
  return Number.isFinite(s) && s >= 0 && s <= 1 ? s : null
}


// The near plane's share of the camera's height over the highest ground
// (GuestPages.nearShare), floor and cap.  Log depth discards what's nearer
// than the near plane (czm_writeLogDepth), and a late frame corrected to a
// camera that came down since has its ground nearer than when drawn: at a
// half, a frame drawn at 80 km composed at 40 km lost a fifth of its ground
// (design/CesiumGuest.md, "Zooming out and back").  A share s keeps a frame
// whole to a camera come down to about 0.7 s of its height (a point of the
// ground at a distance d is at least d cos θ along the view axis, θ its angle
// off it, under 45° at the corners of a 45° field overscanned on 16:10), and
// a correction's largest entry, about the move over twice the near plane, is
// (the heights' ratio − 1) / (2 s).  A tenth (a seventh, 5 × the ratio) left
// holes on the M2 when frames never waited and a fast zoom outran them; a
// fiftieth keeps a frame whole to a 35th of its height (25 × the ratio): a
// dive at ×1.6 a frame with frames 10 old, 3 holes at a tenth and none, the
// depth's error at most 7e-3 against 3e-3 (design/CesiumGuest.md, "A hole
// round the point below").
const NEAR_SHARE = 0.02


// The overscan when frames never wait (GuestPages.overscan): a field whose
// half-angles' tangents are a quarter wider, about 6° more each side at
// celestiary's 45° field on a 16:10 screen, where a drag low down turns
// 0.29° a pixel (dragControls.js) and a frame's lag at 300 px/s is ~6°.
// It costs Cesium k² the tiles drawn (1.56×), at the camera's detail.
const OVERSCAN_NO_WAIT = 1.25
// The widest ?cesiumOverscan taken.
const OVERSCAN_MAX = 3
// How many posted views' overscan scales are kept (_overscanned): views a
// frame being drained can be for.
const OVERSCAN_VIEWS_N = 64
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


/**
 * @param {object} end A frame-end
 * @returns {boolean} Whether it ends a night lights part: 'emission', or
 *   'lights' from a guest page before GUEST_VERSION 3
 */
function isLights(end) {
  return end.part === 'emission' || end.part === 'lights'
}
