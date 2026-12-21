import {BufferAttribute, BufferGeometry} from 'three'


const _unitSpheres = new Map()


/**
 * A sphere's geometry, as three's SphereGeometry gives it (the same
 * vertices in the same order, normals, uvs and index), built in typed arrays
 * from a unit sphere made once for each resolution: its positions scaled,
 * its normals, uvs and index shared.  three's took 35 to 40 ms to build the
 * near surfaces' 512 × 256 (on SwiftShader's machine), once for each body,
 * Earth's and the Moon's in a frame at a travel's start
 * (design/Transitions.md).
 *
 * @param {number} radius
 * @param {number} widthSegments
 * @param {number} heightSegments
 * @returns {BufferGeometry}
 */
export function sphereGeometry(radius, widthSegments, heightSegments) {
  widthSegments = Math.max(3, Math.floor(widthSegments))
  heightSegments = Math.max(2, Math.floor(heightSegments))
  const key = `${widthSegments}x${heightSegments}`
  let unit = _unitSpheres.get(key)
  if (!unit) {
    unit = unitSphere(widthSegments, heightSegments)
    _unitSpheres.set(key, unit)
  }
  const geom = new BufferGeometry()
  geom.setIndex(unit.index)
  const position = new Float32Array(unit.position.length)
  for (let i = 0; i < position.length; i++) {
    position[i] = unit.position[i] * radius
  }
  geom.setAttribute('position', new BufferAttribute(position, 3))
  geom.setAttribute('normal', unit.normal)
  geom.setAttribute('uv', unit.uv)
  geom.parameters = {radius, widthSegments, heightSegments, phiStart: 0, phiLength: Math.PI * 2, thetaStart: 0,
    thetaLength: Math.PI}
  return geom
}


/**
 * @param {number} widthSegments
 * @param {number} heightSegments
 * @returns {object} {position: Float64Array, normal, uv, index}: the shared
 *   attributes, and the positions to scale
 */
function unitSphere(widthSegments, heightSegments) {
  const row = widthSegments + 1
  const count = row * (heightSegments + 1)
  const position = new Float64Array(count * 3)
  const normal = new Float32Array(count * 3)
  const uv = new Float32Array(count * 2)
  let i = 0
  for (let iy = 0; iy <= heightSegments; iy++) {
    const v = iy / heightSegments
    const y = Math.cos(v * Math.PI)
    const ring = Math.sqrt(1 - (y * y))
    // The poles' uvs, as three's: half a segment in.
    const uOffset = iy === 0 ? 0.5 / widthSegments : (iy === heightSegments ? -0.5 / widthSegments : 0)
    for (let ix = 0; ix <= widthSegments; ix++, i++) {
      const u = ix / widthSegments
      const phi = u * Math.PI * 2
      const x = -ring * Math.cos(phi)
      const z = ring * Math.sin(phi)
      position[(i * 3)] = x
      position[(i * 3) + 1] = y
      position[(i * 3) + 2] = z
      const len = Math.sqrt((x * x) + (y * y) + (z * z)) || 1
      normal[(i * 3)] = x / len
      normal[(i * 3) + 1] = y / len
      normal[(i * 3) + 2] = z / len
      uv[(i * 2)] = u + uOffset
      uv[(i * 2) + 1] = 1 - v
    }
  }
  // Two triangles a quad, one at each pole's row.
  const triangles = (2 * widthSegments * (heightSegments - 2)) + (2 * widthSegments)
  const index = count > 65535 ? new Uint32Array(triangles * 3) : new Uint16Array(triangles * 3)
  let k = 0
  for (let iy = 0; iy < heightSegments; iy++) {
    for (let ix = 0; ix < widthSegments; ix++) {
      const a = (iy * row) + ix + 1
      const b = (iy * row) + ix
      const c = ((iy + 1) * row) + ix
      const d = ((iy + 1) * row) + ix + 1
      if (iy !== 0) {
        index[k++] = a
        index[k++] = b
        index[k++] = d
      }
      if (iy !== heightSegments - 1) {
        index[k++] = b
        index[k++] = c
        index[k++] = d
      }
    }
  }
  return {position, normal: new BufferAttribute(normal, 3), uv: new BufferAttribute(uv, 2),
    index: new BufferAttribute(index, 1)}
}
