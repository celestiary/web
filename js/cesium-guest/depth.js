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
  return texture && core ? core.idOf(texture) ?? null : null
}


/**
 * Cesium's exact depth for the frame its scene just drew on this page, in
 * the host's context (CesiumLayers._exactDepth, `?cesium=page`): its depth
 * texture, which the same-page link's replay made there (by the recorder's
 * id, as a guest page's: GuestPages.depthOf), and the near and far of its
 * one frustum (`frustumCommandsList`, as portal-netgl's `cesiumFrameEnd`
 * reads them), which its log depth was written with,
 * log2(w − near + 1) / log2(far − near + 1).
 *
 * @param {object} scene Cesium's
 * @param {?object} core portal-netgl's guest (`makeNetGLCesiumGuest().core`)
 * @param {?object} replay The link's (`makeNetGLImmediateLink().replay`)
 * @returns {?{texture: object, near: number, logRange: number}} Null for a
 *   frame of several frusta, whose depth is per frustum, or no texture
 */
export function pageDepth(scene, core, replay) {
  const frusta = scene?.frustumCommandsList
  if (frusta?.length !== 1) {
    return null
  }
  const id = depthTextureId(scene, core)
  const texture = id === null ? null : replay?.handleOf?.(id) ?? null
  const {near, far} = frusta[0]
  return texture && near > 0 && far > near ? {texture, near, logRange: Math.log2(far - near + 1)} : null
}
