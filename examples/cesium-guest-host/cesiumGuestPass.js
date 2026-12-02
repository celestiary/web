// The Cesium guest's frame as a pass of three.js's EffectComposer, between
// three's own passes (design/CesiumGuestAPI.md, "In a post-processing chain").
// The guest's frame is drained into a target of the pass's own (8-bit, no
// multisampling), then drawn over the composer's buffer through a decode:
// its values are sRGB-encoded light, where the composer's buffers hold linear
// light (its OutputPass encodes at the end).  postprocessing's (pmndrs)
// EffectComposer takes a Pass of the same shape: render(renderer, inputBuffer,
// outputBuffer); draw into inputBuffer there, as here into readBuffer.

import {
  Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, WebGLRenderTarget,
} from 'three'
// three/addons/ is three's exports' name for examples/jsm/, which the
// import resolver doesn't read.
// eslint-disable-next-line import/no-unresolved
import {FullScreenQuad, Pass} from 'three/addons/postprocessing/Pass.js'


/** The guest's frame over the composer's buffer, in linear light. */
export class CesiumGuestPass extends Pass {
  /**
   * @param {object} host createCesiumGuestHost's
   * @param {object} [opts]
   * @param {boolean} [opts.decode] sRGB-decode the frame (true for a linear buffer, as EffectComposer's)
   */
  constructor(host, {decode = true} = {}) {
    super()
    this.host = host
    // Drawn over the buffer it's given; the next pass reads that same buffer.
    this.needsSwap = false
    this.target = new WebGLRenderTarget(1, 1, {depthBuffer: true, stencilBuffer: false})
    this.material = new ShaderMaterial({
      uniforms: {tFrame: {value: this.target.texture}, uDecode: {value: decode ? 1 : 0}},
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D tFrame;
        uniform float uDecode;
        varying vec2 vUv;
        vec3 decode(vec3 c) {
          return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
        }
        void main() {
          vec4 c = texture2D(tFrame, vUv);
          // Premultiplied: decode the colour, not the coverage.
          vec3 rgb = c.a > 0.0 && uDecode > 0.5 ? decode(c.rgb / c.a) * c.a : c.rgb;
          gl_FragColor = vec4(rgb, c.a);
        }`,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    })
    this.quad = new FullScreenQuad(this.material)
    this._clearColor = new Color()
  }


  /**
   * @param {number} width
   * @param {number} height
   */
  setSize(width, height) {
    this.target.setSize(width, height)
  }


  /**
   * @param {object} renderer
   * @param {object} writeBuffer
   * @param {object} readBuffer The composer's buffer so far, drawn over
   */
  render(renderer, writeBuffer, readBuffer) {
    // The frame alone, on transparent black.
    renderer.setRenderTarget(this.target)
    const color = renderer.getClearColor(this._clearColor)
    const alpha = renderer.getClearAlpha()
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, true, false)
    renderer.setClearColor(color, alpha)
    if (!this.host.drain(this.target)) {
      return
    }
    // Over the buffer, as the composer's next pass will read it.
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer)
    this.quad.render(renderer)
  }


  /** Free the target and the material. */
  dispose() {
    this.target.dispose()
    this.material.dispose()
    this.quad.dispose()
  }
}

