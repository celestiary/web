import {
  AdditiveBlending,
  Group,
  LinearSRGBColorSpace,
  MeshPhongMaterial,
  Object3D,
  SRGBColorSpace,
  ShaderChunk,
  Texture,
  Vector3,
} from 'three'
import {
  assertFinite,
  assertInRange,
} from '@pablo-mayrgundter/testing.js/testing.js'
import Object from './object.js'
import Places from './Places.js'
import SpriteSheet from './SpriteSheet.js'
import {bodyProminenceRank, bodyRank} from './labelDeclutter.js'
import {BODY_LABELS, labelFont} from './labelStyle.js'
import {
  FovLOD, MOON_POINT_LEVEL, discMeanValue, farPointLevel, handoffRatio, newFarPoint, pointSwitchDistance,
} from './farPoint.js'
import {newSmallDiscUniforms, smallDiscShaderMod, updateSmallDisc} from './smallDisc.js'
import {FLAT_NORMAL, standInMaps, textureMean} from './standInMaps.js'
import {
  point,
  sphere,
} from './shapes.js'
import Rings from './rings/Rings.js'
import * as Material from './material.js'
import {rotationModel} from './iauRotation.js'
import {meanElements} from './meanElements.js'
import {ORBIT_LINE_POINTS, unitEllipse} from './orbitPath.js'
import {newWideLineStrip} from './wideLines.js'
import {dataUrl} from '../dataUrl.js'
import {monthBlendOfJulianDay, monthlyPath} from './monthly.js'
import MonthMaps, {monthMapShaderMod} from './monthMaps.js'
import {sharedImage} from './sharedImage.js'
import {FAR_OBJ, OVERLAY_LAYER, labelTextColor, toRad} from '../shared.js'
import {exposureAt, nightLightRadiance} from './exposure.js'
import {lunarSurfaceShaderMod, newLunarSurfaceUniforms, updateLunarSurface} from './lunarSurface.js'
import {groundLightShaderMod, newGroundLightUniforms, setGroundMonth, updateGroundLight} from './atmos/groundLight.js'
import CloudMap from './clouds/CloudMap.js'
import {newCloudShell} from './clouds/CloudShell.js'
import CloudVolume from './clouds/CloudVolume.js'
import {SEA_ICE_RGB, newSeaIceUniforms, seaIceShaderMod, setSeaIceMap, updateSeaIce} from './seaice/seaIceShader.js'
import {creditGibs} from './gibs.js'
import {followCredit} from '../credits.js'
import {cloudParams} from './clouds/cloudPhysics.js'
import {capitalize, named} from '../utils.js'
import {sceneColors} from '../theme.js'


// Orbit lines: blue, added over the scene, as before as 1 px GL lines.
const ORBIT_COLOR = sceneColors.orbit
const ORBIT_WIDTH_PX = 1.5


// A label's depth, in radii toward the eye from the body's centre.
const LABEL_LIFT = 1.1

// Bodies that keep their own orientation rather than the IAU model: Earth,
// turned by Greenwich Mean Sidereal Time, which follows Horizons' Earth
// (ITRF93) to 0.002°, where the IAU's own low-precision Earth model is
// 0.14° off.  iauRotation.test.js checks both.
const OWN_ORIENTATION = new Set(['earth'])


/** */
export default class Planet extends Object {
  /**
   * A new planet at its place in orbit.
   * https://en.wikipedia.org/wiki/Orbital_elements
   * https://en.wikipedia.org/wiki/Equinox#Celestial_coordinate_systems
   * https://en.wikipedia.org/wiki/Epoch_(astronomy)#Julian_years_and_J2000
   */
  constructor(scene, props, isMoon = false, isTest = false) {
    super(props.name, props)
    this.scene = scene
    this.initialCameraDistance = this.props.radius.scalar * 10
    this.isMoon = isMoon
    // The IAU WGCCRE pole and prime meridian (iauRotation.js), or null.
    this.iauModel = OWN_ORIENTATION.has(this.name) ? null : rotationModel(this.name)
    if (isTest) {
      this.loadNoOrbit()
    } else {
      this.load()
    }
  }


  /** */
  load() {
    const orbit = this.props.orbit
    const group = this.scene.newGroup(`${this.name}.group`)

    // Unrotated, as are group and the parent's orbitPosition: positions
    // Animation writes are in the scene's frame, relative to the primary.
    // The orbit line is laid by Animation: on the mean-element ellipse of
    // date (meanElements.js), or, for the planets and the Moon, as the
    // body's path sampled from its ephemeris (orbitPath.js).
    const orbitPlane = this.scene.newGroup(`${this.name}.orbitPlane`)
    group.add(orbitPlane)

    const orbitShape = this.newOrbit(this.scene, orbit, this.name)
    orbitPlane.add(orbitShape)

    const orbitPosition = this.scene.newGroup(`${this.name}.orbitPosition`)
    orbitPlane.add(orbitPosition)

    // Attaching this property triggers orbit of planet during animation.
    // See animation.js#animateSystem.
    orbitPosition.orbit = this.props.orbit
    // Published mean elements (Pluto, the moons), or null.
    orbitPosition.elements = meanElements(this.props.orbit)
    // For bodies whose orbit line Animation re-lays each frame.
    orbitPosition.orbitShape = orbitShape
    // Close up, the line is drawn through the body's centre to a small
    // fraction of this (bodyLine.js).
    orbitPosition.bodyRadius = this.props.radius.scalar

    const planetTilt = this.scene.newGroup(`${this.name}.planetTilt`)
    orbitPosition.add(planetTilt)
    // Tilt the planet's pole away from scene +Y (= NEP) toward the celestial
    // pole.  The scene frame is X = vernal equinox, Y = NEP, Z = -ecl-Y; the
    // EQ↔EC pivot axis is the VE direction (= scene +X), so axial obliquity
    // is rotation around scene +X.  After rotateX(-ε), local +Y maps to
    //   (0, cos ε, -sin ε)
    // which is the IAU North Celestial Pole in the scene frame — verified
    // by the celestialFrame test "earth axial tilt places NCP at expected
    // scene direction".  Using rotateZ instead would put the pole in the
    // X-Y plane, 90° away from NCP, and any subsequent spin then turns the
    // body around the wrong axis.
    // A body whose pole is unknown (2026 ED138) has none: it stands on the
    // ecliptic's.
    planetTilt.rotateX(-assertInRange(this.props.axialInclination ?? 0, 0, 360) * toRad)
    // Bodies with an IAU rotation model are turned by Animation instead:
    // planetTilt to the body's equator (its pole, and the node its prime
    // meridian is measured from), the spun node below by the meridian W.
    // rotateX can only lean a pole toward ecliptic longitude 90°, which is
    // right for Earth alone.
    if (this.iauModel) {
      planetTilt.poleModel = this.iauModel
    }

    const planet = this.newPlanet(this.scene, orbitPosition, this.isMoon)
    planetTilt.add(named(planet, 'new planet'))

    this.add(group)
  }


  loadNoOrbit() {
    const planet = this.newPlanet(this.scene, {}, this.isMoon)
    this.add(named(planet, 'new planet'))
  }


  /**
   * The orbit line: a group holding a wide line strip (`group.line`, a
   * Line's position attribute and draw range; wideLines.js), which starts as
   * the orbit's unit ellipse, centred, in the XZ plane, scaled to the
   * semi-major axis.  Animation lays it on a mean-element orbit
   * (layOrbitShape), or, for the planets and the Moon, rewrites its
   * vertices in place with the body's sampled path (orbitPath.js).
   *
   * @param {object} scene
   * @param {object} orbit
   * @returns {Object3D}
   */
  newOrbit(scene, orbit) {
    const group = named(new Group(), 'orbit')
    const positions = unitEllipse(assertInRange(orbit.eccentricity, 0, 1), new Float32Array(ORBIT_LINE_POINTS * 3))
    // Wide lines (wideLines.js), as the asterisms: a strip with a Line's
    // position attribute and draw range, which orbitPath.js and bodyLine.js
    // rewrite in place.  On the overlay layer, as the labels: drawn after
    // the atmosphere pass, depth-tested against the scene depth it writes,
    // so the bodies still hide what's behind them, and writing no depth of
    // its own.  In the scene pass a quad's depth told the atmosphere there
    // was something there, at that distance: from Earth's surface its own
    // orbit, end-on and near, cut the sky's ray short and showed as a dark
    // blotch, and lines farther off were hazed into gaps.
    const pathShape = newWideLineStrip(positions, {
      name: 'orbit line',
      color: ORBIT_COLOR,
      width: ORBIT_WIDTH_PX,
      material: {blending: AdditiveBlending, depthTest: true, depthWrite: false, transparent: true},
    })
    pathShape.layers.set(OVERLAY_LAYER)
    group.add(pathShape)
    group.line = pathShape
    const orbitScaled = orbit.semiMajorAxis.scalar
    group.scale.setScalar(orbitScaled)
    // Shown as the orbits are now (Scene.overlayShown, which Scene.add
    // applies again with the group's fade): a planet loaded after orbits
    // were turned off, or with a link that hides them, never draws one.
    group.visible = scene.overlayShown ? scene.overlayShown('o') : true
    return group
  }


  /**
   * Creates a planet with waypoint, surface, atmosphere and locations and set
   * to rotate.
   *
   * @returns {Object3D}
   */
  newPlanet(scene, orbitPosition, isMoon) {
    const planet = new Object3D // scene.newObject(this.name, this.props, );
    const surfaceRadius = assertFinite(this.props.radius.scalar)
    // Attaching this property triggers rotation of planet during animation.
    planet.siderealRotationPeriod = this.props.siderealRotationPeriod
    // Its prime meridian, and a texture that follows the clouds rather
    // than the meridian (Jupiter), for Animation.
    planet.meridianModel = this.iauModel
    planet.textureRotation = this.props.texture_rotation
    // Attaching this is used by scene#goTo.
    planet.orbitPosition = orbitPosition
    planet.props = this.props
    if (scene.objects) { // hack
      scene.objects[this.name] = planet
    }

    if (this.props.has_locations) {
      const places = this.loadLocations(this.props)
      // Stash a reference on the rotating planet node so Scene.togglePlanetLabels
      // can toggle places visibility alongside the planet name labels (both
      // belong to the 'p' overlay group — see DESIGN.md "Overlays & visibility").
      planet.places = places
      // Shown as the 'p' group is now, for the same reason: without this,
      // places would be drawn under a link that has 'p' off.
      places.visible = scene.overlayShown ? scene.overlayShown('p') : true
      planet.add(places)
    }

    // An object must have a mesh to have onBeforeRender called, so
    // add a little invisible helper.
    const placeholder = point({
      opacity: 0, // invisible
      depthTest: false,
      depthWrite: false,
      transparent: true,
    })
    // Delay load and render for planet to only the first time camera is close
    // enough to see it, or it's targeted (preloadNear, Scene.setTarget):
    // then its textures load while the camera travels there.
    let near = null
    const buildNear = () => {
      if (!near) {
        near = this.nearShape()
        planet.add(near)
        planet.surface = near.userData.surface
        if (this.props.clouds) {
          // Outside the surface group: a Cesium layer hides that, and the
          // clouds are drawn over Cesium's surface too (Planet.md, Clouds).
          planet.clouds = this.newCloudShell(planet)
          planet.add(planet.clouds)
        }
        if (this.seaIceUniforms) {
          // Its map loads and fades from here; the surface's shader and
          // Cesium's layer draw it (seaice/; Planet.md, Sea ice).
          planet.seaIce = this.newSeaIceNode(planet)
          planet.add(planet.seaIce)
        }
      }
    }
    // A request, served on the next animation frame (Animation calls
    // preAnimCb), so a target change doesn't build meshes and start
    // downloads synchronously.
    planet.preloadNear = () => {
      planet.preAnimCb = () => {
        buildNear()
        planet.preAnimCb = null
      }
    }
    // False while the near shape's colour map is loading.
    planet.surfaceReady = () => near !== null && near.userData.ready()
    placeholder.onBeforeRender = () => {
      buildNear()
      placeholder.onBeforeRender = null
      delete placeholder['onBeforeRender']
    }
    planet.add(placeholder)

    const farPoint = newFarPoint(isMoon)
    this.handOffFarPoint(farPoint, isMoon)

    const farDist = surfaceRadius * 3e2
    const labelTooNearDist = surfaceRadius * 3e1
    const labelTooFarDist = isMoon ? farDist * 5e1 : farDist * 5e4
    const pointTooFarDist = farDist * 1e12

    // Scaled to the canvas's pixels too (farPoint.js meshReach): the mesh
    // until its disc is smaller than the point.
    const planetLOD = new FovLOD({drawnSize: true, radius: surfaceRadius})
    planetLOD.addLevel(planet, 1)
    // A point once the mesh would be under ~1.6 px across (45° fov over
    // 640 px): a sub-pixel mesh, lit at its albedo, fades to nothing.  (It
    // was 10 AU, when a fixed, blown-out exposure kept sub-pixel meshes
    // bright.)  The distances are at 45°; FovLOD scales them to the camera's
    // fov, so zooming by narrowing it brings the mesh in.
    // CesiumLayers.meshRange reads this too.
    planetLOD.addLevel(farPoint, pointSwitchDistance(surfaceRadius))
    planetLOD.addLevel(FAR_OBJ, pointTooFarDist)

    const labelLOD = new FovLOD()
    // Its label, where its name doesn't read as one (`2026 ED138`, from
    // `ed138`), as a spacecraft's.
    const name = this.props.label ?? capitalize(this.name)
    // TODO: single sheet for all planets/moons
    // Sized by how large the body looks (labelStyle.js BODY_LABELS).
    const labelSheet = named(new SpriteSheet(1, name, labelFont(BODY_LABELS), [0, 0], false, false, {scalable: true}),
        'label')
    labelSheet.add(0, 0, 0, name, labelTextColor)
    const labelSprites = labelSheet.compile()
    // Drawn after the atmosphere pass, so it doesn't haze the label; still
    // depth-tested against the scene (ThreeUI.render).
    labelSprites.layers.set(OVERLAY_LAYER)
    // A double click or tap on it goes to the body (labelPick.js).
    labelSprites.userData.labelTargets = [{kind: 'body', name: this.name}]
    // Where it touches another label, the larger body's name wins
    // (labelDeclutter.js).
    labelSprites.userData.declutter = true
    labelSprites.userData.labelRank = [bodyRank(surfaceRadius)]
    // Sized, dimmed and ranked by how large the body looks, among the bodies'
    // names in view (labelStyle.js styleLabels): its distance over its radius.
    labelSprites.userData.labelStyle = BODY_LABELS
    labelSprites.userData.labelMeasure = (i, cam, at) => cam.distanceTo(at) / surfaceRadius
    labelSprites.userData.labelRankOf = bodyProminenceRank
    // Depth in front of the body's near side, so the body itself doesn't
    // hide it: at exactly the near side it tied with the body's own depth
    // (and Cesium's ground sphere, CesiumLayers._writeGroundDepths) where
    // they overlap, and the two fought.
    labelSheet.setTowardEye(surfaceRadius * LABEL_LIFT)
    labelLOD.addLevel(FAR_OBJ, labelTooNearDist)
    labelLOD.addLevel(labelSprites, labelTooNearDist)
    labelLOD.addLevel(FAR_OBJ, labelTooFarDist)
    // Shown as the 'p' group is now (see newOrbit above).
    labelLOD.visible = scene.overlayShown ? scene.overlayShown('p') : true

    const group = new Object3D
    group.add(named(planetLOD, 'planet LOD'))
    group.add(named(labelLOD, 'label LOD'))

    // group.renderOrder = 1
    return group
  }


  /**
   * The far point's level each frame (farPoint.js farPointLevel): the
   * marker far off, the light the disc will show where the mesh takes
   * over, so the hand-off doesn't step (DESIGN.md, "The far
   * point").  The disc's light is worked out from its colour map's mean
   * (textureMeans.json) or its albedo, its phase and the exposure the
   * frame renders with; a body without a mean keeps the marker.
   *
   * @param {object} farPoint newFarPoint's
   * @param {boolean} isMoon
   */
  handOffFarPoint(farPoint, isMoon) {
    const mean = textureMean(this.name)
    if (!mean) {
      return
    }
    // The brighter of the colour map's mean (linear, times its gain) and the
    // body's albedo: where the map is brighter than the descriptor's albedo
    // (Mars's 0.26 against 0.15), the disc drawn is the map's; where the disc
    // has light the map hasn't (Earth's sky over its 0.09 ground), its
    // albedo (0.37) is nearer.
    const mapLuma = ((0.2126 * mean[0]) + (0.7152 * mean[1]) + (0.0722 * mean[2])) * (this.props.texture_gain ?? 1)
    const meanAlbedo = Math.max(mapLuma, this.props.albedo ?? 0)
    const radius = this.props.radius.scalar
    const marker = isMoon ? MOON_POINT_LEVEL : 1
    const size = farPoint.material.size
    const body = new Vector3()
    const cam = new Vector3()
    const sun = new Vector3()
    farPoint.onBeforeRender = (renderer, scene, camera) => {
      farPoint.getWorldPosition(body)
      camera.getWorldPosition(cam)
      const world = this.scene?.worldGroup
      if (world) {
        world.getWorldPosition(sun)
      } else {
        sun.set(0, 0, 0)
      }
      const distance = body.distanceTo(cam)
      const fromSun = body.distanceTo(sun)
      if (!(distance > radius) || !(fromSun > 0)) {
        return
      }
      const toSun = sun.sub(body).normalize()
      const toCam = cam.sub(body).normalize()
      const phase = Math.acos(Math.min(Math.max(toSun.dot(toCam), -1), 1))
      const pixelRatio = renderer.getPixelRatio()
      const heightPx = renderer.domElement?.height ?? 0
      const radiusPx = radius / Math.sqrt((distance * distance) - (radius * radius)) *
        camera.projectionMatrix.elements[5] * heightPx / 2
      const level = farPointLevel({
        marker,
        radiusPx,
        value: discMeanValue(meanAlbedo, renderer.toneMappingExposure / exposureAt(fromSun), phase),
        ratio: handoffRatio(distance, radius, camera),
        pointPx: size * pixelRatio,
      })
      farPoint.material.color.setRGB(level, level, level, LinearSRGBColorSpace)
    }
  }


  /**
   * Build a Places group for this planet's surface POIs: empty, its
   * catalogue (data/<its dir>/places.json) fetched when the camera approaches
   * the body, or something else asks (Places.ensureLoaded; #258).
   *
   * @param {object} props
   * @returns {Places}
   */
  loadLocations(props) {
    const places = new Places(this.name, props.radius.scalar)
    this.places = places
    return places
  }


  /**
   * A colour map that follows the simulation date, two months' pictures
   * blended by the day (monthMaps.js; Planet.md, "The months blended by
   * day").  Its second texture and the mix are `this.monthMaps.uniforms`,
   * for the surface shader (monthMapShaderMod).  A month's picture is the
   * one the clouds and Cesium's base layer take from too (sharedImage.js):
   * fetched once.
   *
   * @param {string} pattern Under textures/, with `{MM}` for the month
   * @returns {Texture}
   */
  monthlyMap(pattern) {
    const maps = new MonthMaps(
        (month) => sharedImage(dataUrl(`textures/${monthlyPath(pattern, month)}.jpg`)),
        Material.colorMapSpace(this.props),
        () => this.scene?.revealed !== true)
    this.monthMaps = maps
    let last = null
    this.preAnimCb = (time) => {
      const now = performance.now()
      const blend = monthBlendOfJulianDay(time.simTimeJulianDay())
      maps.step(blend, last === null ? 0 : (now - last) / 1000)
      last = now
      // The ground under the air follows the months too (groundLight.js).
      if (this.props.atmosphere) {
        setGroundMonth(this.props.atmosphere, blend)
      }
    }
    return maps.map
  }


  /**
   * A surface with a shiny hydrosphere and bumpy terrain materials.
   * TODO(pablo): get shaders working again.
   *
   * @returns {Object3D}
   */
  nearShape() {
    // Optional per-body subdirectory under /textures/ — keeps a
    // body's many maps (terrain, hydro, atmos, night…) organized.
    const texDir = this.props.texture_dir || ''
    const monthly = this.props.texture_monthly
    // The colour map's encoding (HDR.md, "Colour spaces"): a picture's sRGB,
    // decoded by the GPU on each sample, or the Moon's linear stretch of I/F.
    const colorSpace = Material.colorMapSpace(this.props)
    const surfaceMaterial = Material.cacheMaterial(
        this.name, undefined, texDir, monthly ? this.monthlyMap(monthly) : undefined, colorSpace)
    // Rock and cloud aren't metallic, and metalness takes from the diffuse
    // light that exposure.js calibrates against.  Oceans' shine comes from
    // the hydrosphere metalness map, which scales this.
    surfaceMaterial.metalness = this.props.texture_hydrosphere ? 0.2 : 0
    surfaceMaterial.roughness = 0.8
    // The colour map's linear values to the body's albedo (Planet.md,
    // "Albedo"): a picture's level is its maker's choice, so the gain puts
    // the decoded map's mean at the body's measured geometric albedo; the
    // Moon's, a linear stretch of I/F, at its normal albedo.
    surfaceMaterial.color.setScalar(this.props.texture_gain ?? 1)
    const lunar = this.props.photometry === 'lunar'
    if (lunar) {
      // The lunar photometric function is the regolith's whole reflectance
      // (lunarSurface.js): no Fresnel sheen at the limb, which made this
      // Moon's bright limb 3% over Cesium's (CESIUM.md, parity).
      surfaceMaterial.specularIntensity = 0
    }
    if (this.props.texture_terrain) {
      const terrainTex = Material.pathTexture(`${texDir}${this.name}_terrain`)
      surfaceMaterial.bumpMap = terrainTex
      surfaceMaterial.bumpScale = 0.10
      // Not a roughness map too: elevation isn't gloss, and low, dark
      // ground read as shiny, a glint at the subsolar point (Mars).
      surfaceMaterial.roughness = 1.0
    }
    if (this.props.texture_normal) {
      // The relief's slopes as a tangent-space normal map (u east, v
      // north; three's tangent frame from the derivatives), at their true
      // size, so the terminator is as rough as the ground (Planet.md,
      // "Relief").  Not a bump map: three's bump is in screen space, a
      // slope per pixel that flattens as the view zooms in.
      surfaceMaterial.normalMap = Material.pathTexture(`${texDir}${this.name}_normal`)
    }
    // Build a chain of fragment-shader mods: hydrosphere ocean roughness +
    // night-side emissive city lights, both applied via a single
    // onBeforeCompile (Three.js calls onBeforeCompile exactly once when
    // the shader is first compiled).
    const shaderMods = []
    // Two months' maps mixed by the date (monthMaps.js).
    if (monthly) {
      // For a probe: the months shown and their mix.
      surfaceMaterial.userData.monthMaps = this.monthMaps
    }
    let nightSunDirUniform = null
    if (this.props.texture_hydrosphere) {
      const hydroTex = Material.pathTexture(`${texDir}${this.name}_hydro`)
      surfaceMaterial.metalnessMap = hydroTex
      surfaceMaterial.reflectivity = 0.2
      surfaceMaterial.roughnessMap = hydroTex
      // https://franky-arkon-digital.medium.com/make-your-own-earth-in-three-js-8b875e281b1e
      // 5. Insert our custom roughness calculation
      // if the ocean map is white for the ocean, then we have to reverse the b&w values for roughness
      // We want the land to have 1.0 roughness, and the ocean to have a minimum of 0.5 roughness
      shaderMods.push((shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;

        #ifdef USE_ROUGHNESSMAP

          vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
          // reversing the black and white values because we provide the ocean map
          texelRoughness = vec4(1.0) - texelRoughness;

          // reads channel G, compatible with a combined OcclusionRoughnessMetallic (RGB) texture
          roughnessFactor *= clamp(texelRoughness.g, 0.5, 1.0);

        #endif
      `)
      })
    }
    // The day's sea ice over the ocean (seaice/; Planet.md, "Sea ice"),
    // after the hydrosphere's roughness, which it overrides on the pack.
    if (this.props.sea_ice) {
      this.seaIceUniforms = newSeaIceUniforms()
      shaderMods.push(seaIceShaderMod(this.seaIceUniforms))
    }
    if (this.props.texture_night) {
      // City lights / night-side emissive map.  Drop a NASA "Black Marble"
      // (or equivalent equirectangular night-lights JPG) at
      // public/textures/<name>_night.jpg — public domain at
      // https://earthobservatory.nasa.gov/features/NightLights.  Without
      // the file the load fails silently and the night-side stays dark.
      // A picture, sRGB-encoded like the day side's (Planet.md, "Brightness"):
      // decoded, so its full white is NIGHT_LIGHT_RADIANCE and its dimmer
      // texels are their linear share of it.
      const nightTex = Material.pathTexture(`${texDir}${this.name}_night`, undefined, SRGBColorSpace)
      // Shared uniform: written by the surface mesh's onBeforeRender each
      // frame, read by the patched fragment shader.  Same Vector3 ref so
      // the GLSL sees live values without re-binding.
      nightSunDirUniform = {value: new Vector3(0, 0, -1)}
      const nightMapUniform = {value: nightTex}
      // Stash on the material so the surface mesh's onBeforeRender can
      // find it without a closure (multiple Earth instances would all
      // share material via cacheMaterial — though that doesn't happen
      // today).
      surfaceMaterial.userData.uSunDirection = nightSunDirUniform
      // And the map, for a page that draws no ground (the sky guest, js/sky/sky.js).
      surfaceMaterial.userData.uNightMap = nightMapUniform
      shaderMods.push((shader) => {
        shader.uniforms.uNightMap = nightMapUniform
        shader.uniforms.uSunDirection = nightSunDirUniform
        // Inject uniforms after <common> (always present) and the
        // night-side emissive add BEFORE <tonemapping_fragment> so the
        // city lights pass through the same tonemap+gamma chain as the
        // rest of the surface.  Earlier rev tried `<output_fragment>` —
        // that chunk was renamed `<opaque_fragment>` in r155+, so the
        // string-replace silently failed and night lights didn't show.
        // vNormal is in VIEW space; uSunDirection is updated per-frame
        // (in onBeforeRender below) into the same view space.
        // The lights are a radiance in three's units (NIGHT_LIGHT_RADIANCE
        // of a sunlit white's, irradianceAt(1 AU) / π), which the exposure
        // multiply in tonemapping_fragment then scales as it does the lit
        // surface.  Tweak per texture: composite "Earth at night" textures
        // (with land visible as faint grey) need a lower level than pure
        // NASA Black Marble (mostly black with bright cities).
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <common>',
            `#include <common>
             uniform sampler2D uNightMap;
             uniform vec3 uSunDirection;`,
        )
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <tonemapping_fragment>',
            `vec3 nightLight = texture2D(uNightMap, vMapUv).rgb;
             // smoothstep around terminator: 0 fully day, 1 fully night
             float nightFactor = smoothstep(-0.05, 0.05, -dot(normalize(vNormal), uSunDirection));
             gl_FragColor.rgb += nightLight * nightFactor * ${nightLightRadiance().toExponential(4)};
             #include <tonemapping_fragment>`,
        )
      })
    }
    // The Moon: lit by its photometric function, and by earthshine
    // (lunarSurface.js).
    const lunarUniforms = lunar ? newLunarSurfaceUniforms() : null
    if (lunarUniforms) {
      shaderMods.push(lunarSurfaceShaderMod(lunarUniforms))
    }
    // A body with air: its ground lit through it, while the pass draws it
    // (groundLight.js; composition.md, "The ground's light").  Airless
    // bodies' shaders are as they were.
    const atmos = this.props.atmosphere
    const groundUniforms = atmos && !lunar ? newGroundLightUniforms() : null
    if (groundUniforms) {
      shaderMods.push(groundLightShaderMod(groundUniforms, ShaderChunk.lights_fragment_begin))
    }
    // While its maps load, stand-ins (standInMaps.js; Planet.md, "While the
    // maps load"): the colour map's mean, a flat normal.  So the surface
    // is drawn from the first frame it's wanted, as bright as it will be,
    // on the way there and on arriving; the real maps take their place as
    // they come in.
    const swapInMaps = standInMaps(surfaceMaterial, {map: textureMean(this.name), normalMap: FLAT_NORMAL},
        {map: colorSpace})
    // Last: a disc a few pixels across, antialiased and shaded as the
    // sphere (smallDisc.js; Planet.md, "Small discs"), its coverage over
    // whatever the mods above added.
    const discUniforms = newSmallDiscUniforms()
    shaderMods.push(smallDiscShaderMod(discUniforms))
    // After it: two months' maps mixed by the date, in every sample of the
    // map, the small disc's too (monthMaps.js).
    if (monthly) {
      shaderMods.push(monthMapShaderMod(this.monthMaps.uniforms))
    }
    const modCount = shaderMods.length
    const seaIce = Boolean(this.seaIceUniforms)
    surfaceMaterial.onBeforeCompile = (shader) => {
      for (const fn of shaderMods) {
        fn(shader)
      }
    }
    // Every body's onBeforeCompile reads the same; which mods it runs
    // doesn't.  Read when the program is built, so after Rings chains its
    // own onBeforeCompile (Saturn's ring shadow).
    surfaceMaterial.customProgramCacheKey = function() {
      const flags = `${lunar ? '|lunar' : ''}${groundUniforms ? '|ground' : ''}${monthly ? '|monthly' : ''}` +
        `${seaIce ? '|seaice' : ''}`
      return `${this.onBeforeCompile.toString()}|mods:${modCount}${flags}`
    }

    // Bump surface resolution from sphere()'s default (128 segs ≈ 16k tris,
    // ~310 km triangle edge at Earth scale) to 512 (~262k tris, ~78 km
    // edge).  At close range — landing, low-altitude flight — the smaller
    // triangles plus tighter chord-to-arc fit reduce sub-pixel rasterization
    // gaps that previously let the sun show through Earth.  Cost per body
    // is trivial on a modern GPU; one planet's worth of triangles dwarfed
    // by the star catalog.
    const surface = named(sphere({radius: this.props.radius.scalar, resolution: 512, matr: surfaceMaterial}), 'planet surface')

    // Per-frame: the small disc's uniforms, and the sun direction (view
    // space) for the night-lights shader.  Sun lives at world origin;
    // transform direction-from-planet-to-sun into the camera's view frame.
    const _planetWorld = new Vector3()
    const _sunWorld = new Vector3()
    const _earthWorld = new Vector3()
    const radius = this.props.radius.scalar
    surface.onBeforeRender = (renderer, scene, camera) => {
      updateSmallDisc(discUniforms, renderer, camera, surface, radius)
      if (groundUniforms) {
        updateGroundLight(groundUniforms, atmos)
      }
      if (lunarUniforms) {
        // The Sun is at the world group's origin (Scene: rebased to the target).
        const world = this.scene.worldGroup
        if (world) {
          world.getWorldPosition(_sunWorld)
        } else {
          _sunWorld.set(0, 0, 0)
        }
        const earth = this.scene.objects?.earth
        updateLunarSurface(lunarUniforms, surface, camera, _sunWorld, earth ? earth.getWorldPosition(_earthWorld) : null)
      }
      if (nightSunDirUniform) {
        surface.getWorldPosition(_planetWorld)
        nightSunDirUniform.value.copy(_planetWorld).negate().normalize()
        nightSunDirUniform.value.transformDirection(camera.matrixWorldInverse)
      }
    }
    // const surface = named(sphere({radius: this.props.radius.scalar, wireframe: true, color: 0x00ff00}), 'planet surface')
    surface.renderOrder = 1
    // The texture's centre column is at east longitude texture_longitude,
    // where three's sphere puts longitude 0 (coords.js).  Planet.md lists
    // each texture's, and how it was checked.
    surface.rotation.y = (this.props.texture_longitude || 0) * toRad
    if (this.props.texture_atmosphere && !this.props.atmosphere) {
      surface.add(this.newClouds())
    }
    if (this.props.rings && this.props.rings.texture) {
      const ringsObj = new Rings(this.props)
      ringsObj.injectPlanetShadow(surfaceMaterial)
      surface.add(ringsObj)
    }
    // No glow for a body without atmosphere data: those are airless (or,
    // like Europa, have an exosphere far too thin to see), so their limb is
    // sharp.  A decorative rim shell here used to glow all the way round,
    // shadow side included; bodies with an atmosphere get a physically lit
    // limb from the atmosphere pass.
    const group = new Group
    group.add(surface)
    // Not drawn until its colour map, or the map's stand-in, is in: a map
    // without its image draws black, and the atmosphere pass hazed that
    // into a blue disc before the surface appeared (ThreeUI gates the pass
    // on this too).  Only a body with no mean on record waits.
    group.userData.ready = () => Boolean(surfaceMaterial.map?.image)
    group.userData.surface = surface
    surface.visible = group.userData.ready()
    if (!swapInMaps() || !surface.visible) {
      group.preAnimCb = () => {
        const swapped = swapInMaps()
        if (group.userData.ready()) {
          surface.visible = true
          if (swapped) {
            group.preAnimCb = null
          }
        }
      }
    }
    return named(group, 'planet surface and guides')
  }


  /**
   * The node that keeps Earth's sea ice on the date (seaice/; Planet.md,
   * "Sea ice"; the atlas while the clock steps, "The atlas").  Its map's loader is a chunk of its own, imported on the
   * node's first frame (the first load's budget: AGENTS.md), whose texture
   * then takes the shader's stand-in's place; `userData.map` is the
   * SeaIceMap once it's in.  Each frame it starts the day's load once the date has
   * settled, unless the clock is stepping by days (Earth breathing), when
   * it holds its day as the clouds do; it sets the shader's share (the
   * first map's fade, 0 with the sea ice off) and keeps GIBS's credit
   * while the ice is drawn.
   *
   * @param {Object3D} planet The rotating node
   * @returns {Object3D}
   */
  newSeaIceNode(planet) {
    const node = new Object3D()
    node.name = 'sea ice'
    node.userData.map = null
    let loading = null
    const credit = followCredit((on) => creditGibs('sea-ice', on))
    node.preAnimCb = (time) => {
      const map = node.userData.map
      if (!map) {
        loading ??= import('./seaice/SeaIceMap.js').then(({default: SeaIceMap, syncSeaIceLayer}) => {
          // The atlas's files from the data's base, as the textures' (dataUrl).
          const seaIce = new SeaIceMap({shown: () => this.scene?.revealed === true, atlasUrl: dataUrl})
          node.userData.map = seaIce
          // Cesium's globe's layer of it (CesiumLayers._setCesiumView).
          node.userData.syncCesium = (body, on) => syncSeaIceLayer(body, seaIce, on, SEA_ICE_RGB)
          setSeaIceMap(this.seaIceUniforms, seaIce)
        }).catch((err) => {
          console.warn('[sea ice] couldn\'t load the sea ice\'s code; none drawn', err)
        })
        updateSeaIce(this.seaIceUniforms, 0)
        return
      }
      // Stepping by days (Earth breathing), the atlas's frames; else the day's map.
      map.update(time.simTime, Date.now(), performance.now(), time.stepDays > 0 && !time.isPaused)
      this.seaIceUniforms.uSeaIceMap.value = map.current
      const on = planet.surfaceReady() && (this.scene?.seaIceShown?.() ?? true)
      if (on) {
        map.drawn()
      }
      const share = on ? map.gain() : 0
      updateSeaIce(this.seaIceUniforms, share)
      credit(share > 0 && map.status.ready)
    }
    return node
  }


  /**
   * The far-field cloud shell, from the simulation date's satellite
   * pictures (clouds/; Planet.md, "Clouds").
   *
   * @param {Object3D} planet The rotating node
   * @returns {Object3D}
   */
  newCloudShell(planet) {
    const texDir = this.props.texture_dir || ''
    const map = new CloudMap({
      groundPattern: this.props.texture_monthly,
      bundledPath: `${texDir}${this.name}_atmos.jpg`,
      fillPath: `${texDir}${this.name}_atmos_fill.jpg`,
      // A map first drawn once the scene is on screen fades in (CloudMap.gain).
      shown: () => this.scene?.revealed === true,
    })
    const radius = this.props.radius.scalar
    // The volumetric clouds up close (CloudVolume.js), for a body with
    // their parameters (cloudPhysics.js BODY_CLOUDS): the shell hands over
    // to them, and ThreeUi draws them after the shell.
    const volume = cloudParams(this.name) ? new CloudVolume(radius, map) : null
    // Drawn once the surface under it is, while the clouds are on
    // (Scene.toggleClouds).
    return newCloudShell(radius, map, {ready: () => planet.surfaceReady() && (this.scene?.cloudsShown?.() ?? true),
      volume, atmos: this.props.atmosphere})
  }


  /**
   * The old cloud shell, for a body with a cloud texture and no atmosphere
   * data (none now: Earth's are newCloudShell's).
   *
   * @returns {Object3D}
   */
  newClouds() {
    // TODO: https://threejs.org/examples/webgl_shaders_sky.html
    const texDir = this.props.texture_dir || ''
    const atmosTex = Material.pathTexture(`${texDir}${this.name}`, '_atmos.jpg')
    const atmosphereScaleHeight = 8.5e3 // earth
    const shape = sphere({
      radius: this.props.radius.scalar + atmosphereScaleHeight,
      matr: new MeshPhongMaterial({
        color: 0xffffff,
        alphaMap: atmosTex,
        transparent: true,
        specularMap: atmosTex,
        shininess: 100,
        depthWrite: false,
        depthTest: false,
      }),
    })
    shape.name = `${this.name}.clouds`
    return shape
  }
}

