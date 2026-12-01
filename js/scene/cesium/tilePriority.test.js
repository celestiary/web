import {describe, expect, it} from 'bun:test'
import {setTilePriority, tilePriorityOf} from './tilePriority.js'


describe('the order Cesium\'s tiles load in (tilePriority.js)', () => {
  it('is Cesium\'s unless the page asks for the nearest first', () => {
    expect(tilePriorityOf('')).toBe(null)
    expect(tilePriorityOf(undefined)).toBe(null)
    expect(tilePriorityOf('?tilePriority=angle')).toBe(null)
    expect(tilePriorityOf('?a=1&tilePriority=distance')).toBe('distance')
  })

  it('ranks the near ground ahead of the far strip along the view\'s centre', () => {
    const cesiums = (1 - Math.cos(20 * Math.PI / 180)) * 900
    const provider = {computeTileLoadPriority: (tile) => tile.cesiums}
    const globe = {_surface: {tileProvider: provider}}
    const near = {_distance: 900, cesiums}
    const far = {_distance: 40000, cesiums: (1 - Math.cos(2 * Math.PI / 180)) * 40000}
    // Cesium's: the far tile 2° off centre loads before the near one 20° below it.
    expect(provider.computeTileLoadPriority(far)).toBeLessThan(provider.computeTileLoadPriority(near))
    expect(setTilePriority(globe, 'distance')).toBe(true)
    expect(provider.computeTileLoadPriority(near)).toBeLessThan(provider.computeTileLoadPriority(far))
  })

  it('leaves a globe as it is otherwise, or a body with no globe (a tileset)', () => {
    const original = () => 1
    const globe = {_surface: {tileProvider: {computeTileLoadPriority: original}}}
    expect(setTilePriority(globe, null)).toBe(false)
    expect(globe._surface.tileProvider.computeTileLoadPriority).toBe(original)
    expect(setTilePriority(undefined, 'distance')).toBe(false)
  })
})
