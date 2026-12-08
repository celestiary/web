import {describe, expect, it} from 'bun:test'
import {MAX_CREDITS, creditsOf, sanitizeCredits} from './credits.js'
import {depthTextureId} from './depth.js'
import {CESIUM_GUEST_HOSTS, DEFAULT_GUEST_PAGE, dataBase, guestOptions, guestPage} from './origins.js'
import {BLDRS_ORIGINS, bldrsHostOrigin, guestTiles} from './tiles.js'
import {guestSeaIce} from './seaIce.js'
import {SEA_ICE_RGB} from '../scene/seaice/seaIceShader.js'
import {hostOrigin} from '../layer/origins.js'


describe('the guest page celestiary loads', () => {
  it('is the default, and none with ?cesium=page', () => {
    expect(guestOptions('').href).toBe(DEFAULT_GUEST_PAGE)
    expect(guestOptions('?cesium=page')).toBe(null)
    expect(guestOptions('?cesium=page&cesiumGuest=http://localhost:5491/')).toBe(null)
    expect(guestOptions('?cesiumGuest=http://localhost:5491/').href).toBe('http://localhost:5491/cesium-guest.html')
  })

  it('is the fork\'s Pages by default', () => {
    expect(guestOptions('?cesium=iframe').href).toBe(DEFAULT_GUEST_PAGE)
    // Main's, without a build's CESIUM_GUEST_PAGE (a PR preview's own).
    expect(DEFAULT_GUEST_PAGE).toBe('https://pmy.party/cesium-portal/cesium-guest.html')
  })

  it('is another copy only on an allowed origin, the page named or the directory\'s', () => {
    expect(guestOptions('?cesium=iframe&cesiumGuest=http://localhost:5491/').href)
        .toBe('http://localhost:5491/cesium-guest.html')
    expect(guestPage('http://127.0.0.1:8080/x/cesium-guest.html?a=1').href).toBe('http://127.0.0.1:8080/x/cesium-guest.html?a=1')
    const warn = console.warn
    console.warn = () => {}
    try {
      expect(guestOptions('?cesium=iframe&cesiumGuest=https://evil.example/').href).toBe(DEFAULT_GUEST_PAGE)
    } finally {
      console.warn = warn
    }
    expect(guestPage('https://celestiary.org/web/pr-preview/pr-1/cesium-guest.html').href)
        .toBe('https://celestiary.org/web/pr-preview/pr-1/cesium-guest.html')
    expect(guestPage('https://pablo-mayrgundter.github.io/cesium-portal/pr-preview/pr-310/').href)
        .toBe('https://pablo-mayrgundter.github.io/cesium-portal/pr-preview/pr-310/cesium-guest.html')
    // The maintainer's site's own domain, where the old address redirects.
    expect(guestPage('https://pmy.party/cesium-portal/').href).toBe('https://pmy.party/cesium-portal/cesium-guest.html')
    expect(guestPage('https://cesium.celestiary.org/cesium-guest.html')).toBe(null)
    expect(guestPage('https://evil.example/cesium-guest.html')).toBe(null)
    expect(guestPage('javascript:alert(1)')).toBe(null)
    expect(guestPage('not a url')).toBe(null)
  })
})


describe('the guest\'s host and data', () => {
  it('takes its host only from the allow-list', () => {
    expect(hostOrigin({ancestors: ['https://celestiary.org']}, CESIUM_GUEST_HOSTS)).toBe('https://celestiary.org')
    // The maintainer's github.io site: portal's demos and the example host.
    expect(hostOrigin({ancestors: ['https://pablo-mayrgundter.github.io']}, CESIUM_GUEST_HOSTS))
        .toBe('https://pablo-mayrgundter.github.io')
    expect(hostOrigin({ancestors: ['https://pmy.party']}, CESIUM_GUEST_HOSTS)).toBe('https://pmy.party')
    expect(hostOrigin({ancestors: ['https://evil.github.io']}, CESIUM_GUEST_HOSTS)).toBe(null)
    expect(hostOrigin({search: '?host=http://127.0.0.1:5490'}, CESIUM_GUEST_HOSTS)).toBe('http://127.0.0.1:5490')
  })

  it('takes Bldrs Share and its deploy previews as hosts, and no look-alike', () => {
    for (const host of ['https://bldrs.ai', 'https://www.bldrs.ai',
      'https://deploy-preview-2415--bldrs-share-prod.netlify.app', 'https://deploy-preview-7--bldrs-share.netlify.app']) {
      expect(bldrsHostOrigin({ancestors: [host]})).toBe(host)
      expect(bldrsHostOrigin({referrer: `${host}/share/v/p/index.ifc`})).toBe(host)
      // Not on celestiary's own list: Share's hosts are tiles.js's.
      expect(hostOrigin({ancestors: [host]}, CESIUM_GUEST_HOSTS)).toBe(null)
    }
    for (const host of ['https://bldrs.ai.evil.example', 'http://bldrs.ai',
      'https://deploy-preview-1--bldrs-share-prod.netlify.app.evil.example',
      'https://deploy-preview-x--bldrs-share-prod.netlify.app', 'https://evil-deploy-preview-1--bldrs-share.netlify.app',
      'https://celestiary.org', 'null']) {
      expect(bldrsHostOrigin({ancestors: [host]})).toBe(null)
    }
    expect(bldrsHostOrigin({referrer: 'not a url'})).toBe(null)
  })

  it('fetches data only from an allowed host', () => {
    expect(dataBase('https://celestiary.org/')).toBe('https://celestiary.org/')
    expect(dataBase('http://127.0.0.1:5490/')).toBe('http://127.0.0.1:5490/')
    expect(dataBase('https://evil.example/')).toBe(null)
    expect(dataBase(null)).toBe(null)
    expect(dataBase('nonsense')).toBe(null)
  })
})


describe('credits across the iframe', () => {
  // A credit container as Cesium fills it, as far as creditsOf reads it.
  const el = (tagName, props = {}, children = []) => ({
    tagName, children, ...props,
    get textContent() {
      return props.text ?? children.map((c) => c.textContent).join('')
    },
    querySelector: (sel) => (sel === 'img' && children.some((c) => c.tagName === 'IMG') ? {} : null),
    closest: () => props.parentLink ?? null,
  })

  it('reads text, links and logos', () => {
    const link = {href: 'https://cesium.com/'}
    const root = el('DIV', {}, [
      el('DIV', {}, [el('IMG', {src: 'https://cesium.com/logo.png', parentLink: link})]),
      el('SPAN', {text: 'Earthstar Geographics'}),
      el('A', {href: 'https://visibleearth.nasa.gov/', text: 'NASA Blue Marble'}),
    ])
    expect(creditsOf(root)).toEqual([
      {img: 'https://cesium.com/logo.png', href: 'https://cesium.com/'},
      {text: 'Earthstar Geographics'},
      {text: 'NASA Blue Marble', href: 'https://visibleearth.nasa.gov/'},
    ])
  })

  it('keeps only text, http(s) links and https or data images', () => {
    expect(sanitizeCredits([
      {text: ' ok ', href: 'javascript:alert(1)'},
      {img: 'http://insecure.example/i.png'},
      {img: 'data:image/png;base64,AAAA', href: 'http://example.org/'},
      {text: '', img: 'javascript:x'},
      'not an object',
    ])).toEqual([
      {text: 'ok'},
      {img: 'data:image/png;base64,AAAA', href: 'http://example.org/'},
    ])
    expect(sanitizeCredits('nonsense')).toEqual([])
    expect(sanitizeCredits(Array.from({length: 100}, () => ({text: 'x'.repeat(1000)})))).toHaveLength(MAX_CREDITS)
    expect(sanitizeCredits([{text: 'x'.repeat(1000)}])[0].text).toHaveLength(300)
  })
})


describe('Earth\'s sea ice on the guest page', () => {
  // The map's module as the chunk has it, its map and layer faked.
  const fakeModule = () => {
    const calls = {loads: 0, shown: [], atlas: [], synced: [], opts: null}
    class FakeMap {
      constructor(opts) {
        calls.opts = opts
        this.status = {date: null, ready: false}
        this.version = 0
        this.drawnCalls = 0
      }

      show(day) {
        calls.shown.push(day)
      }

      showAtlas(ms) {
        calls.atlas.push(ms)
      }

      drawn() {
        this.drawnCalls++
      }

      gain() {
        return 1
      }
    }
    const load = () => {
      calls.loads++
      return Promise.resolve({default: FakeMap, syncSeaIceLayer: (body, map, on, rgb) => calls.synced.push({body, map, on, rgb})})
    }
    return {calls, load}
  }
  const settle = () => new Promise((r) => setTimeout(r, 0))

  it('loads nothing until a view asks for ice', async () => {
    const {calls, load} = fakeModule()
    const ice = guestSeaIce(load)
    const body = {}
    // Another body, or a host before GUEST_VERSION 6: no seaIce.
    ice.apply(body, undefined)
    ice.apply(body, null)
    // The host's map has no day yet; or 'W' is off from the start.
    ice.apply(body, {day: null, on: true})
    ice.apply(body, {day: '2026-04-15', on: false})
    await settle()
    expect(calls.loads).toBe(0)
    expect(ice.status()).toBe(null)
  })

  it('shows the host\'s day, on or off by the view, in the ice\'s colour', async () => {
    const {calls, load} = fakeModule()
    const ice = guestSeaIce(load)
    const body = {}
    ice.apply(body, {day: '2026-04-15', on: true})
    ice.apply(body, {day: '2026-04-15', on: true})
    await settle()
    expect(calls.loads).toBe(1)
    ice.apply(body, {day: '2026-04-15', on: true})
    expect(calls.shown).toEqual(['2026-04-15'])
    expect(calls.synced).toHaveLength(1)
    const [first] = calls.synced
    expect(first.body).toBe(body)
    expect(first.on).toBe(true)
    expect(first.rgb).toBe(SEA_ICE_RGB)
    expect(first.map.drawnCalls).toBe(1)
    // 'W' off: the layer synced off (alpha 0), no frame counted as drawn.
    ice.apply(body, {day: '2026-04-16', on: false})
    expect(calls.synced[1].on).toBe(false)
    expect(first.map.drawnCalls).toBe(1)
    expect(calls.shown).toEqual(['2026-04-15', '2026-04-16'])
    expect(ice.status()).toMatchObject({version: 0, gain: 1})
  })

  it('blends the host\'s atlas frame while its clock steps, from the host\'s data', async () => {
    const {calls, load} = fakeModule()
    const ice = guestSeaIce(load)
    ice.apply({}, {day: '2026-04-15', atlas: null, on: true})
    await settle()
    expect(typeof calls.opts.atlasUrl).toBe('function')
    ice.apply({}, {day: '2026-04-15', atlas: 1.75e12, on: true})
    ice.apply({}, {day: '2026-04-15', atlas: 1.7501e12, on: true})
    expect(calls.atlas).toEqual([1.75e12, 1.7501e12])
    expect(calls.shown).toEqual([])
    // A host whose clock stepped before its first day: the atlas's time alone loads the map.
    const second = fakeModule()
    const ice2 = guestSeaIce(second.load)
    ice2.apply({}, {day: null, atlas: 1.75e12, on: true})
    await settle()
    ice2.apply({}, {day: null, atlas: 1.75e12, on: true})
    expect(second.calls.loads).toBe(1)
    expect(second.calls.atlas).toEqual([1.75e12])
    // The host's clock stops: its day again.
    ice.apply({}, {day: '2026-05-23', atlas: null, on: true})
    expect(calls.shown).toEqual(['2026-05-23'])
  })

  it('keeps a failure out of the frame', async () => {
    const load = () => Promise.resolve({default: class {
      show() {
        throw new Error('broken')
      }
    }, syncSeaIceLayer: () => {}})
    const ice = guestSeaIce(load)
    ice.apply({}, {day: '2026-04-15', on: true})
    await settle()
    const warn = console.warn
    const warnings = []
    console.warn = (...args) => warnings.push(args)
    try {
      ice.apply({}, {day: '2026-04-15', on: true})
      ice.apply({}, {day: '2026-04-15', on: true})
    } finally {
      console.warn = warn
    }
    expect(warnings).toHaveLength(1)
  })
})


describe('what the guest draws, and whose ion it spends (guestTiles)', () => {
  const tokens = {celestiary: 'celestiary-token', bldrs: 'bldrs-token'}

  it('keeps celestiary\'s imagery and token for its own hosts', () => {
    expect(guestTiles('https://celestiary.org', '?body=earth', tokens)).toEqual({imagery: 'default', token: 'celestiary-token'})
    expect(guestTiles('http://localhost:5400', '', tokens)).toEqual({imagery: 'default', token: 'celestiary-token'})
  })

  it('draws OpenStreetMap with no ion on tiles=open, for any host', () => {
    expect(guestTiles('https://celestiary.org', '?tiles=open', tokens)).toEqual({imagery: 'osm', token: ''})
  })

  it('gives Bldrs Share OpenStreetMap, and ion only on its own token when it asks', () => {
    for (const host of BLDRS_ORIGINS) {
      expect(guestTiles(host, '', tokens)).toEqual({imagery: 'osm', token: ''})
      expect(guestTiles(host, '?tiles=open', tokens)).toEqual({imagery: 'osm', token: ''})
      expect(guestTiles(host, '?tiles=ion', tokens)).toEqual({imagery: 'ion', token: 'bldrs-token'})
    }
    const preview = 'https://deploy-preview-2415--bldrs-share-prod.netlify.app'
    expect(guestTiles(preview, '?tiles=ion', tokens).token).toBe('bldrs-token')
  })

  it('gives Bldrs Share the free tiles on tiles=free, with no ion', () => {
    for (const host of [...BLDRS_ORIGINS, 'https://deploy-preview-2415--bldrs-share-prod.netlify.app']) {
      expect(guestTiles(host, '?body=earth&tiles=free', tokens)).toEqual({imagery: 'free', token: ''})
    }
  })

  it('gives any allowed host the free tiles on tiles=free, with no token', () => {
    for (const host of ['https://celestiary.org', 'http://localhost:8080', 'https://pablo-mayrgundter.github.io', 'https://pmy.party']) {
      expect(guestTiles(host, '?tiles=free', tokens)).toEqual({imagery: 'free', token: ''})
    }
  })

  it('never hands celestiary\'s token to a Bldrs host', () => {
    for (const search of ['', '?tiles=ion', '?tiles=open', '?tiles=free', '?tiles=default']) {
      expect(guestTiles('https://bldrs.ai', search, tokens).token).not.toBe('celestiary-token')
    }
  })
})


describe('the depth texture the guest names (depth.js; design/NewYorkPeer.md)', () => {
  const core = {idOf: (t) => ({globe: 3, scene: 4})[t] ?? null}
  const manager = (texture) => ({getDepthStencilTexture: () => ({_texture: texture})})
  const scene = (globeDepth) => ({
    _environmentState: {useGlobeDepthFramebuffer: globeDepth},
    _view: {globeDepth: {colorFramebufferManager: manager('globe')}, sceneFramebuffer: {_colorFramebuffer: manager('scene')}},
  })

  it('is the globe depth\'s when the scene draws into it, else the scene framebuffer\'s', () => {
    expect(depthTextureId(scene(true), core)).toBe(3)
    expect(depthTextureId(scene(false), core)).toBe(4)
  })

  it('is null with no scene, no texture, or one the recorder doesn\'t know', () => {
    expect(depthTextureId(null, core)).toBe(null)
    expect(depthTextureId({_environmentState: {}, _view: {}}, core)).toBe(null)
    expect(depthTextureId(scene(true), {idOf: () => undefined})).toBe(null)
  })
})
