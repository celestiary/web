import {
  CustomBlending,
  FrontSide,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector3,
} from 'three'
import {irradianceAt} from '../exposure.js'
import {sphereGeometry} from '../sphereGeometry.js'
import {CLOUD_LAYER} from '../../shared.js'
import {CLOUD_ALBEDO} from './cloudSource.js'
import {GROUND_LIGHT_GLSL, newGroundLightUniforms, updateGroundLight} from '../atmos/groundLight.js'
import {creditGibs} from '../gibs.js'
import {followCredit} from '../../credits.js'


/**
 * Earth's far-field cloud shell: a sphere at the cloud deck's height,
 * textured with the coverage map (CloudMap), lit by the Sun in exposure
 * units, and casting its shadow on the ground behind it.  On its own layer
 * (CLOUD_LAYER), drawn by ThreeUi into the scene buffer after the Cesium
 * composite and before the atmosphere pass, so one shell covers both sides
 * of the swap and sits inside the atmosphere: the pass hazes it, as the
 * ground under it, and it covers the night lights under it, Cesium's and
 * celestiary's alike.  Planet.md, "Clouds".
 *
 * Premultiplied-over: colour × coverage, and an alpha that is the pixel's
 * coverage by the cloud and by its shadow, `1 − (1 − c)(1 − s)` (portal's
 * alpha contract: alpha is coverage).
 *
 * The far field only: from close to the deck its texels (16 km) are a blur,
 * so the shell fades out as the camera comes down to it (farFieldOpacity),
 * and from below it isn't drawn.  The volumetric clouds (CloudVolume.js,
 * #169) take over across that band, seeded by the same map: the shell
 * holds until they are ready (shellOpacity).  Both take the map's fade in
 * (CloudMap.gain): the day's first map comes in over 1.2 s, not in a frame.
 */


/** Cloud deck height over the ground sphere, metres. */
export const CLOUD_HEIGHT_M = 6000

/**
 * The camera's height over the deck at which the shell starts to fade out,
 * and where it's gone, metres: the band the volumetric clouds (#169,
 * CloudVolume.js) cross in over.  With them ready the band is in two
 * halves (VOLUME_FADE_M, SHELL_FADE_M): the volume comes in over the whole
 * shell through the upper half, then the shell goes from under the volume
 * through the lower, so the sky is never half cloud over half sea where
 * both are cloud (fading both at once dipped the band's middle a quarter).
 */
export const FAR_FIELD_FADE_M = [24000, 4000]
export const VOLUME_FADE_M = [24000, 14000]
export const SHELL_FADE_M = [14000, 4000]

/**
 * How much of the sunlight a fully covering cloud takes from the ground
 * under its shadow: the direct beam, less the sky's light, which still
 * reaches it.
 */
export const SHADOW_STRENGTH = 0.6

// Mip level of the shadow's lookup: a shadow is softer than its cloud.
const SHADOW_LOD = 1.5

const SEGMENTS = 256


/**
 * @param {number} cameraHeightM The camera's height over the ground sphere
 * @param {number} [cloudHeightM]
 * @returns {number} The far-field shell's opacity, 1 from high up, fading
 *   to 0 as the camera comes down to the deck
 */
export function farFieldOpacity(cameraHeightM, cloudHeightM = CLOUD_HEIGHT_M) {
  return fadeOver(cameraHeightM, FAR_FIELD_FADE_M, cloudHeightM)
}


/**
 * @param {number} cameraHeightM The camera's height over the ground sphere
 * @param {Array<number>} band [hi, lo] over the deck, metres
 * @param {number} [cloudHeightM]
 * @returns {number} 1 above the band, 0 below it, a smoothstep between
 */
export function fadeOver(cameraHeightM, band, cloudHeightM = CLOUD_HEIGHT_M) {
  const [hi, lo] = band
  const x = Math.min(Math.max((cameraHeightM - cloudHeightM - lo) / (hi - lo), 0), 1)
  return x * x * (3 - (2 * x))
}


/**
 * The shell's opacity against the volume's readiness (CloudVolume
 * readiness): with the volume ready, whole until it has come in over the
 * shell, then fading out from under it through the band's lower half
 * (SHELL_FADE_M); without it, the far-field fade over the whole band.
 *
 * @param {number} cameraHeightM The camera's height over the ground sphere
 * @param {number} volumeReadiness 0 to 1
 * @returns {number}
 */
export function shellOpacity(cameraHeightM, volumeReadiness) {
  const alone = farFieldOpacity(cameraHeightM)
  const withVolume = fadeOver(cameraHeightM, SHELL_FADE_M)
  return alone + ((withVolume - alone) * volumeReadiness)
}


/**
 * Whether the clouds are drawn so they can be seen, for their source's
 * credit (gibs.js): the shell's or the volume's share over nothing, and the
 * shell's disc at least CREDIT_MIN_PX in radius (from orbit; from inside it,
 * always), so Earth a few pixels across from Jupiter doesn't credit them.
 *
 * @param {number} cloudRadius Metres
 * @param {number} eyeDistance The camera from the body's centre, metres
 * @param {number} fovDeg The camera's vertical field
 * @param {number} heightPx The canvas's height in CSS pixels
 * @param {number} shellShare The shell's opacity
 * @param {number} volumeShare The volume's readiness times the map's gain
 * @returns {boolean}
 */
export function cloudsCredited(cloudRadius, eyeDistance, fovDeg, heightPx, shellShare, volumeShare) {
  if (!(shellShare > 0 || volumeShare > 0)) {
    return false
  }
  if (eyeDistance <= cloudRadius) {
    return true
  }
  const px = Math.asin(cloudRadius / eyeDistance) / ((fovDeg ?? 45) * Math.PI / 180) * (heightPx || 1080)
  return px >= CREDIT_MIN_PX
}


/** The clouds' disc radius on screen, CSS px, from which they're credited. */
export const CREDIT_MIN_PX = 10


/**
 * @param {number} groundRadius The body's radius, metres
 * @param {object} cloudMap A CloudMap
 * @param {object} opts
 * @param {Function} [opts.ready] Whether the body's surface is ready to be
 *   drawn under the clouds
 * @param {object} [opts.volume] The body's CloudVolume, which takes over
 *   from the shell up close; the shell drives its texture building
 * @param {object} [opts.atmos] The body's atmosphere props, for the light
 *   through the air (groundLight.js)
 * @returns {Mesh}
 */
export function newCloudShell(groundRadius, cloudMap, {ready = () => true, volume = null, atmos = null} = {}) {
  const cloudRadius = groundRadius + CLOUD_HEIGHT_M
  // Lit through the air above the tops, as the ground is (groundLight.js).
  const ground = newGroundLightUniforms()
  const material = new ShaderMaterial({
    name: 'cloud shell',
    uniforms: {
      tCoverage: {value: cloudMap.texture},
      uSun: {value: new Vector3(1, 0, 0)},
      uEye: {value: new Vector3()},
      uCloudRadius: {value: cloudRadius},
      // Rc² − Rg²: constant, and in doubles here, where the shader's
      // float32 would lose it.
      uShellOverGround: {value: (cloudRadius * cloudRadius) - (groundRadius * groundRadius)},
      uRadiance: {value: 0},
      uOpacity: {value: 1},
      uShadow: {value: SHADOW_STRENGTH},
      // The tops' height over the air's.
      uCloudH: {value: atmos ? CLOUD_HEIGHT_M / atmos.height.scalar : 0},
      ...ground,
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: FrontSide,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
  })
  const shell = new Mesh(sphereGeometry(cloudRadius, SEGMENTS, SEGMENTS / 2), material)
  shell.name = 'clouds'
  shell.layers.set(CLOUD_LAYER)
  shell.userData.map = cloudMap
  shell.userData.volume = volume
  // Whether the last frame drew GIBS's clouds big enough to see (set in
  // onBeforeRender, which three calls only for a shell it draws), for GIBS's
  // credit (gibs.js); read and cleared here, before the next frame.
  let gibsDrawn = false
  const credit = followCredit((on) => creditGibs('clouds', on))
  shell.preAnimCb = (time) => {
    credit(gibsDrawn)
    gibsDrawn = false
    // While the clock steps by days (Time.setStepDays) the clouds hold the
    // day they had: a day a frame never settles (CloudMap SETTLE_MS), but at
    // a day a second one could, and start a day's tiles each second.
    // Paused, the day's clouds load as ever.
    if (!(time.stepDays > 0 && !time.isPaused)) {
      cloudMap.update(time.simTime)
    }
    volume?.update()
    shell.visible = ready()
    // The first map fades in from here (CloudMap.gain), not from when it
    // was built: it may be in before the surface under it.
    if (shell.visible) {
      cloudMap.drawn()
    }
  }
  const inverse = new Matrix4()
  const eye = new Vector3()
  const sun = new Vector3()
  let world
  shell.onBeforeRender = (renderer, scene, camera) => {
    const u = material.uniforms
    updateGroundLight(u, atmos)
    // The body frame (the shell's own: it's a child of the rotating
    // planet node, untransformed), in doubles: the world positions are
    // ~1.5e11 m.
    inverse.copy(shell.matrixWorld).invert()
    camera.getWorldPosition(eye).applyMatrix4(inverse)
    u.uEye.value.copy(eye)
    // The Sun is at the world group's origin (ThreeUi._exposureSunPos).
    world ??= scene.getObjectByName?.('WorldGroup') ?? null
    if (world) {
      world.getWorldPosition(sun)
    } else {
      sun.set(0, 0, 0)
    }
    sun.applyMatrix4(inverse)
    const sunDistance = sun.length()
    u.uSun.value.copy(sun).normalize()
    // A white cloud's radiance in three's units (Lambert: E·albedo/π), for
    // the renderer's exposure to scale as it does the lit surface: its
    // albedo in linear light, as the ground under it (cloudSource.js).
    u.uRadiance.value = sunDistance > 0 ? CLOUD_ALBEDO * irradianceAt(sunDistance) / Math.PI : 0
    const readiness = volume ? volume.readiness() : 0
    u.uOpacity.value = shellOpacity(eye.length() - groundRadius, readiness) * cloudMap.gain()
    if (cloudMap.fromGibs && !gibsDrawn) {
      gibsDrawn = cloudsCredited(cloudRadius, eye.length(), camera.fov, renderer?.domElement?.clientHeight,
          u.uOpacity.value, readiness * cloudMap.gain())
    }
  }
  return shell
}


const VERTEX = `
varying vec3 vPos;
varying vec2 vUv;
void main() {
  vPos = position;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`


// Body frame: +Y north, +X the prime meridian.  three's sphere has
// u = atan(z, −x) / 2π (0 at −180°) and v = 1 at the north pole; the map's
// row 0 is north, so its t is 1 − v.
const FRAGMENT = `
#define PI 3.141592653589793
uniform sampler2D tCoverage;
uniform vec3 uSun;
uniform vec3 uEye;
uniform float uCloudRadius;
uniform float uShellOverGround;
uniform float uRadiance;
uniform float uOpacity;
uniform float uShadow;
uniform float uCloudH;
${GROUND_LIGHT_GLSL}
varying vec3 vPos;
varying vec2 vUv;

vec2 mapUv(vec3 n) {
  return vec2(fract(atan(n.z, -n.x) / (2.0 * PI)), acos(clamp(n.y, -1.0, 1.0)) / PI);
}

void main() {
  if (uOpacity <= 0.0) discard;
  vec3 n = normalize(vPos);
  vec3 p = n * uCloudRadius;
  float cover = texture2D(tCoverage, vec2(vUv.x, 1.0 - vUv.y)).r * uOpacity;

  // The ground behind the cloud, along the view ray, and the cloud between
  // it and the Sun: its shadow there.
  float shadow = 0.0;
  vec3 d = normalize(p - uEye);
  float b = dot(p, d);
  float disc = b * b - uShellOverGround;
  if (b < 0.0 && disc > 0.0) {
    vec3 g = p + (-b - sqrt(disc)) * d;
    float sunUp = dot(normalize(g), uSun);
    if (sunUp > 0.0) {
      float bs = dot(g, uSun);
      vec3 s = g + (-bs + sqrt(bs * bs + uShellOverGround)) * uSun;
      shadow = uShadow * uOpacity * textureLod(tCoverage, mapUv(normalize(s)), ${SHADOW_LOD.toFixed(1)}).r *
        smoothstep(0.0, 0.05, sunUp);
    }
  }

  float mu = dot(n, uSun);
  gl_FragColor = vec4(uRadiance * (max(mu, 0.0) * groundSunT(uCloudH, mu) + groundSky(uCloudH, mu)), 1.0);
  #include <tonemapping_fragment>
  gl_FragColor.rgb *= cover;
  gl_FragColor.a = 1.0 - (1.0 - cover) * (1.0 - shadow);
}
`
