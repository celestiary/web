/**
 * The id of the depth texture Cesium's scene drew, the one its post-process
 * stages sample (Scene.js: the globe-depth framebuffer's when it draws into
 * one, else the scene framebuffer's), by the recorder's id for it, which the
 * host's replay looks up (portal-netgl 0.6.12 `handleOf`).  Private reads, as
 * `cesiumFrameEnd`'s; null when there's none.
 *
 * @param {object} scene Cesium's
 * @param {object} core portal-netgl's guest
 * @returns {?number}
 */
export function depthTextureId(scene, core) {
  const view = scene?._view
  const framebuffers = scene?._environmentState?.useGlobeDepthFramebuffer ?
    view?.globeDepth?.colorFramebufferManager : view?.sceneFramebuffer?._colorFramebuffer
  const texture = framebuffers?.getDepthStencilTexture?.()?._texture
  return texture ? core.idOf(texture) ?? null : null
}
