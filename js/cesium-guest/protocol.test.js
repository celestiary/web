import fs from 'node:fs'
import path from 'node:path'
import {describe, expect, it} from 'bun:test'
import {GUEST_VERSION} from './origins.js'


/* global Bun */

// The guest page's host API (design/CesiumGuestAPI.md) against its types
// (protocol.d.ts) and against what the page reads and sends (guest.js,
// cesiumBody.js applyView, credits.js, seaIce.js): a field added to one and
// not the others fails here.  The sources are read as text, the fields off
// their lines, so this costs no Cesium.

const HERE = import.meta.dir
const ROOT = path.join(HERE, '..', '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const TYPES = read('js/cesium-guest/protocol.d.ts')
const DOC = read('design/CesiumGuestAPI.md')
const GUEST = read('js/cesium-guest/guest.js')


/**
 * @param {string} source
 * @returns {Map<string, Array<string>>} Each interface's fields, in order
 */
function interfacesOf(source) {
  const out = new Map()
  for (const [, name, body] of source.matchAll(/^export interface (\w+) \{\n([\s\S]*?)\n\}/gm)) {
    out.set(name, [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]))
  }
  return out
}


/**
 * @param {string} source
 * @param {RegExp} pattern With one group
 * @returns {Set<string>}
 */
function matches(source, pattern) {
  return new Set([...source.matchAll(pattern)].map((m) => m[1]))
}


/**
 * @param {string} source
 * @param {string} start The text a block starts with
 * @returns {string} From `start` to the first line that closes it at its indent
 */
function blockOf(source, start) {
  const at = source.indexOf(start)
  expect(at).toBeGreaterThanOrEqual(0)
  const indent = source.slice(source.lastIndexOf('\n', at) + 1, at).match(/^ */)[0]
  const end = source.indexOf(`\n${indent}}`, at)
  return source.slice(at, end)
}


/**
 * @param {string} doc
 * @returns {Map<string, Array<string>>} The doc's field tables, by the type
 *   their `<!-- fields: Name -->` marker names: the first column's names
 */
function docTables(doc) {
  const out = new Map()
  for (const [, name, table] of doc.matchAll(/<!-- fields: (\w+) -->\n((?:\|.*\n)+)/g)) {
    out.set(name, [...table.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]))
  }
  return out
}


const types = interfacesOf(TYPES)
const sorted = (xs) => [...xs].sort()


describe('the Cesium guest page\'s host API', () => {
  it('has types that parse', () => {
    expect(() => new Bun.Transpiler({loader: 'ts'}).transformSync(TYPES)).not.toThrow()
    expect(types.size).toBeGreaterThan(10)
  })

  it('types every field of the view the page reads', () => {
    const applyView = blockOf(read('js/scene/cesium/cesiumBody.js'), 'export function applyView(')
    const read_ = new Set([...matches(applyView, /\bview\.(\w+)/g), ...matches(GUEST, /\bmsg\.view\.(\w+)/g)])
    expect(sorted(types.get('CesiumView'))).toEqual(sorted(read_))
  })

  it('types every field of the messages the page takes', () => {
    const inbound = ['CesiumViewMessage', 'CesiumNewYorkMessage', 'CesiumHeightRequest']
    const fields = new Set(inbound.flatMap((name) => types.get(name)))
    expect(sorted(fields)).toEqual(sorted(matches(GUEST, /\bmsg\??\.(\w+)/g)))
    const kinds = inbound.map((name) => blockOf(TYPES, `export interface ${name} {`).match(/type: '([\w:]+)'/)[1])
    expect(sorted(new Set(kinds))).toEqual(sorted(matches(GUEST, /msg\?\.type === '([\w:]+)'/g)))
  })

  it('types every field of the page\'s own messages', () => {
    const status = blockOf(GUEST, 'const status = {')
    const statusFields = new Set([...matches(status, /^ {6}(\w+)[:,]/gm), ...matches(GUEST, /\bstatus\.(\w+) = /g)])
    expect(sorted(types.get('CesiumStatus'))).toEqual(sorted(statusFields))
    const timing = status.match(/timing: \{(.*)\},?\n/)[1]
    expect(sorted(types.get('CesiumTiming'))).toEqual(sorted(matches(timing, /(?:^|, )(\w+)/g)))
    const posts = [...GUEST.matchAll(/post\(\{(type: '(cesium:[\w]+)'.*)\}\)/g)]
    const byType = new Map(posts.map(([, body, type]) => [type, sorted(matches(body, /(?:^|, )(\w+):/g))]))
    expect(byType.get('cesium:height')).toEqual(sorted(types.get('CesiumHeightAnswer')))
    expect(byType.get('cesium:error')).toEqual(sorted(types.get('CesiumError')))
    const typeOf = (name) => blockOf(TYPES, `export interface ${name} {`).match(/type: '([\w:]+)'/)[1]
    const outbound = ['CesiumStatus', 'CesiumHeightAnswer', 'CesiumError'].map(typeOf)
    expect(sorted(new Set(outbound))).toEqual(sorted(matches(GUEST, /type: '(cesium:\w+)'/g)))
  })

  it('types the credits, the sea ice and the frame-end as the page makes them', () => {
    const credits = read('js/cesium-guest/credits.js')
    expect(sorted(types.get('CesiumCredit'))).toEqual(sorted(matches(credits, /\bcredit\.(\w+) = /g)))
    const seaIce = read('js/cesium-guest/seaIce.js')
    expect(sorted(types.get('CesiumSeaIceView'))).toEqual(sorted(matches(seaIce, /\bseaIce\.(\w+)/g)))
    for (const field of matches(GUEST, /\bend\.(\w+) = /g)) {
      expect(types.get('CesiumGuestFrameEnd')).toContain(field)
    }
  })

  it('types every URL parameter the page reads', () => {
    const newYork = blockOf(read('js/scene/cesium/newYork.js'), 'export function newYorkOptions(')
    const asked = new Set([
      ...matches(GUEST, /params\.get\('(\w+)'\)/g),
      ...matches(blockOf(read('js/layer/origins.js'), 'export function hostOrigin('), /\.get\('(\w+)'\)/g),
      // The city's switch comes in the views (`nyc`), not the page's URL.
      ...[...matches(newYork, /params\.get\('(\w+)'\)/g)].filter((p) => p !== 'nyc'),
      ...matches(read('js/scene/cesium/season.js'), /URLSearchParams\(location\.search\)\.get\('(\w+)'\)/g),
      ...matches(read('js/scene/cesium/detailImagery.js'), /URLSearchParams\(location\.search\)\.get\('(\w+)'\)/g),
      // A host's tiles (Bldrs Share's; tiles.js guestTiles reads the page's search).
      ...matches(read('js/cesium-guest/tiles.js'), /\.get\('(\w+)'\)/g),
    ])
    expect(sorted(types.get('CesiumGuestParams'))).toEqual(sorted(asked))
  })

  it('documents every field the types have, and no other', () => {
    const tables = docTables(DOC)
    expect(tables.size).toBeGreaterThanOrEqual(10)
    for (const [name, fields] of tables) {
      expect(types.has(name)).toBe(true)
      expect({name, fields: sorted(fields)}).toEqual({name, fields: sorted(types.get(name))})
    }
  })

  it('documents every version of the protocol', () => {
    const table = DOC.split('<!-- versions -->\n')[1].split('\n\n')[0]
    const versions = [...table.matchAll(/^\| (\d+) \|/gm)].map((m) => Number(m[1]))
    expect(versions).toEqual(Array.from({length: GUEST_VERSION}, (_, i) => i + 1))
  })
})
