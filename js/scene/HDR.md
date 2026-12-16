# One HDR pipeline: linear scene buffer, one tone map

The design for [#86](https://github.com/celestiary/web/issues/86).  PR A
(steps 1, 2 and 5 of its proposal): the scene renders into a linear,
bright-range buffer in exposure units; the sky joins it in the same units;
Cesium's layers composite into it in the same units; and one tone map, PBR
Neutral, runs once, last.  PR B (steps 3, 4 and 6): the stars, the Milky
Way and the Sun's disc in the same units ([physical stars](#physical-stars)),
the exposure metered from the buffer ([metered exposure](#metered-exposure)),
and the eye-adaptation boost, the transmittance floor and the `beyondAtm`
exemption gone.

Background: [Planet.md, lighting and exposure](Planet.md#lighting-and-exposure)
(the target-keyed exposure), [atmos/composition.md](atmos/composition.md) (the
atmosphere pass), [CESIUM.md](../../CESIUM.md) (the layers).

## Colour spaces

The pipeline is colour-managed: light is linear everywhere between a
texture's sample and the screen, and sRGB only at the two ends.

- **In: a picture is decoded.**  A colour map that is a picture, sRGB-encoded
  as every JPEG and PNG of a body is (its colour map, Earth's night lights,
  the rings' colour), is marked `SRGBColorSpace` (`material.js`
  `colorMapSpace`), so three uploads it as `SRGB8_ALPHA8` and the GPU
  decodes each sample, built-in shader or custom, to linear light before it
  is lit.  A body's `texture_gain` then takes the decoded map to its albedo
  (Planet.md, [albedo](Planet.md#albedo)).
- **A calibrated linear map is not.**  The Moon's colour map is a linear
  stretch of I/F (Planet.md, [the Moon's photometry](Planet.md#the-moons-photometry)),
  not a picture: its descriptor says `texture_encoding: "linear"`, and it is
  read as stored (`LinearSRGBColorSpace`), so its maria and highlands keep
  the Moon's 2.1:1 ratio (decoded they would be 4.5:1).
- **Data is never decoded**: terrain, normal, ocean and opacity maps, the
  cloud coverage, the cloud volume's tables, the Milky Way's and galaxies'
  maps (their own encodings), Cesium's relief map.  They load with no colour
  space (`NoColorSpace`), as they did.
- **Out: the frame is encoded.**  The atmosphere pass tone-maps the linear
  buffer once and encodes the result to sRGB (`encodeOut`;
  `renderer.outputColorSpace` is `SRGBColorSpace`, so three encodes the
  overlay pass too), so a colour picked as a hex shows as its hex.
- **Cesium's layers** are lit in linear light too: a globe's imagery is
  decoded by our Cesium patch before it is lit and its frame sRGB-encoded
  for its 8-bit buffer, a tileset's decoded in `sunlitShader` and its frame
  log-encoded, and the composite's decode inverts either
  ([Cesium in the same units](#cesium-in-the-same-units); CESIUM.md,
  [colour](../../CESIUM.md#colour-the-imagery-decoded)).

Until late 2026 celestiary never decoded or encoded sRGB: textures loaded with
no colour space and a texture's stored 8-bit value was lit as if it were
linear, the result written to the screen as it was ("stored values").  The
screen was encoded first (ccb58876), then the inputs decoded; the constants
fitted on stored values were refitted then (Planet.md, [albedo](Planet.md#albedo);
rings.md; CESIUM.md).  "Linear" below means linear in light: doubling the
Sun doubles the value.

Two kinds of value then live in the pipeline:

- **Scene-referred** (exposure units): lit surfaces, the sky.  1.0 is a white
  Lambertian surface facing the Sun at the exposure target, times
  `DISPLAY_GAIN` (so a sunlit white surface is 1.5).  Unbounded.
- **Display-referred**: what reaches the screen, 0 to 1, after the tone map.
  Also what labels, lines and grids write: they are drawn with
  `toneMapped: false` and their values are meant as display values.  The
  stars, the Milky Way and the Sun's disc wrote display values too until PR
  B made them scene-referred (below).

### Calibrated on the screen

A screen value is what the frame writes, and so the light the display
emits.  Since the atmosphere pass encodes the frame to sRGB (ccb58876) a
grey's screen value is `S(v) = srgbEncode(N(v))`, N the tone map, v in
exposure units; before it, it was `N(v)`.  Every threshold the star field
and the eye's response are calibrated on is a screen value, and is now
written as one, its scene value derived through `screen.js` (`screenOf`,
`sceneOfScreen`, `screenSlope`), so that a change of the output transform
re-derives them all.  Each kept the screen value it had, so the light the
display emits for it is what it was.

The physical inputs stay: the limiting magnitude (6.5), the eye's patch
(9.7′, rod acuity), the eye's threshold contrasts.  What moves is the
dark-adapted gain, which is the knob the limit is set by: `EYE_DARK_GAIN`
is now derived, the gain at which the limit star over the patch shows
`LIMIT_SCREEN`.

| Constant | Its screen value | Before → after |
|---|---|---|
| `LIMIT_SCREEN` (new), the limit star on the screen | 0.08, 20 of 255 | |
| `LIMIT_VALUE` = `sceneOfScreen(LIMIT_SCREEN)`, the limit star at the dark gain | 0.08 | 0.12 → 0.034 |
| `EYE_DARK_GAIN` = `METER_GAIN_MAX` | | 4e6 → 1.13e6 (÷3.54) |
| `METER_FLOOR` (`METER_KEY` over it) | | 7.5e-8 → 2.7e-7 |
| `EXTENDED_GAIN_DARK` (one screen step for the eye's large-field threshold) | the dark sky 5 of 255 | 2.19 → 2.15 |
| `NIGHT_SKY_SKIP_VALUE` (half a screen step) | 0.5 of 255 | 0.018 → 0.0049 |
| `STAR_WING_FLOOR` (0.39 of the dark sky at the dark gain) | | 0.01 → 0.0028 |

In the toe, while N is under sRGB's linear part (0.0031308, 10 of 255 on
the screen), `S = 12.92 · 6.25 · v²`, so `S(v/√12.92) = N(v)`: a frame at
a gain √12.92 = 3.59 lower shows the same screen values there.  The limit
star, at 20 of 255, is past the linear part, and the gain that holds it
is 3.54 lower, not 3.59, so the dark-adapted frame's deep toe is 3% over
its old screen values (5 of 255 shows as 5.15; 10.2 as 10.5), and the
night sky, set by the threshold mapping, is on them exactly.  The
thresholds that are the screen's own are kept, each under half a screen
step: `STAR_VISIBLE_VALUE` (0.004, a third of a step: the quad's cut),
`HDR_MIN_NORMAL` (8e-5 of a step for a grey, a fifth for a saturated
colour, whose weakest channel alone the toe takes), and the Sun's
`VISIBLE_FLOOR` (1e-4).

The limit star keeps its screen value, and so does the faint end, but
the curve above it is the encoding's, not the stored values'.  At the dark
gain on a 1080 px screen, a star's peak, of 255:

| Magnitude | 8 | 7 | 6.5 | 6 | 5 | 4 |
|---|---|---|---|---|---|---|
| Before the encoding (4e6, N) | 9.4 | 39 | 68 | 113 | 233 | 249 |
| Now (1.13e6, S) | 9.7 | 37 | 61 | 88 | 150 | 233 |

The quads and the wings are the same (the wing floor moved with the gain):
magnitude 6 a 9.4 px quad, Sirius 88 px.  Sirius's white core (where the
kernel passes 0.76) is 5.8 px, against 9.1: every star's value is 3.54
times lower.  In light, a star is now linear in its value above the toe,
as a surface is; before, the display's decoding of stored values raised
the light of the brighter stars by its power of 2.2.

What else moves with the dark gain:

- **The adapted luminance** at it (`eye.js` `adaptationLuminance`,
  `METER_KEY` over the gain) is 7.1e-3 cd/m², from 2e-3: just inside the
  CIE's mesopic range (from 5e-3), so the eye's extended gain there is
  2.14, 0.4% under `EXTENDED_GAIN_DARK`.  The night sky's per-pixel grey
  and gain go by its own physical luminance, which doesn't move.
- **The limit away from the cap** is 1.37 magnitudes deeper: it is 6.5 at
  the dark gain and moves with the gain over it, and a fixed gain is now
  3.54 times nearer the cap.  A star at a given gain shows brighter
  through the encoding; at the keyed exposure by day the limit is −8.6
  (−10 before), and at #198's view of HIP 46635 4.5 (3.1).
- **Every frame the meter caps** (a star field, a dark night side) is 3.54
  times darker in exposure units, and shows the same in its deep toe; a
  frame the meter keys (a moonlit landscape over the floor, a lit body) is
  unchanged in exposure units and brighter on the screen through the
  encoding.  The meter's floor counts black as a scene of 7.1e-3 cd/m²,
  still well over the eye's 1e-6.
- **Into the buffer** at the dark gain everything is 3.54 times lower, so
  half-float's floor (6.1e-5) takes stars fainter than about magnitude
  13.4, not 15; the Milky Way's band at the pole is 6e-4.
- **Instruments**: `instrumentStarGain` and the telescope's field are over
  the eye's, and Rubin's copies the eye's dark gain, so they follow.

## Before

| Step | Target | Format | Holds |
|---|---|---|---|
| scene pass (`renderer.render(scene)`) | `_sceneRT` | RGBA8 | lit materials: `N(k·L)`, display; unlit: their own display values; clamped to 1 |
| Cesium composite (`layers.composite`) | `_sceneRT` | RGBA8 | Cesium's display values, premultiplied-over (netgl replay) |
| atmosphere pass | screen | RGBA8 | `mix(s, (1 − e^(−S)) + s·T, strength)`, display; no tone map |
| label overlay | screen | RGBA8 | display |

`N` is PBR Neutral, `k` the target-keyed exposure (`exposure.js`), `L` a
surface's radiance in three's units, `S` the atmosphere pass's in-scatter
(`uSunIntensity × LUT`), `T` its transmittance.  The sky and the scene meet in
display space: the sky's `1 − e^(−S)` is its own soft saturation, not the
scene's tone map.

## After

| Step | Target | Format | Holds |
|---|---|---|---|
| scene pass | `_sceneRT` | **RGBA16F** | lit materials: `k·L` (exposure-only tone map); display-referred ones: `N⁻¹(value)`; scene-referred |
| Cesium composite | `_cesiumRT` (RGBA8) → `_sceneRT` | | Cesium renders into its own target; a pass decodes it to scene-referred and composites it premultiplied-over |
| atmosphere pass | screen | RGBA8 | `N(mix(v, sky + v·T, strength))`: **the one tone map** |
| label overlay | screen | RGBA8 | display, as before |

### Scene pass: exposure only

`renderer.toneMapping = CustomToneMapping`, with three's custom tone-mapping
hook replaced by

    vec3 CustomToneMapping(vec3 color) { return toneMappingExposure * color; }

so a lit material writes `v = k·L` and nothing clamps it (three's
`LinearToneMapping` saturates to 1).  `_sceneRT` keeps `isXRRenderTarget`, the
tag that makes three tone-map into a render target at all.  Everything that
used `toneMappingExposure` (Earth's night lights divide by it) keeps working:
they still see the same exposure.

### Final tone map: PBR Neutral, once

Khronos PBR Neutral, as three's `NeutralToneMapping` without the exposure
multiply (the buffer already holds `k·L`):

    x = min(c.r, c.g, c.b)
    offset = x < 0.08 ? x − 6.25·x² : 0.04          (toe)
    c −= offset
    p = max(c.r, c.g, c.b)
    if p < 0.76: return c
    q = 1 − 0.24² / (p − 0.52)                      (shoulder: new peak)
    c *= q / p
    g = 1 − 1 / (0.15·(p − q) + 1)                  (desaturation)
    return mix(c, vec3(q), g)

It runs at the end of the atmosphere pass, on every path through it (the
pass-through when there's no atmosphere too).  A lit surface with no sky over
it therefore shows `N(k·L)` exactly as before.

### Trying other tone maps

For diagnosing colour (a frame against a photograph), the final map can be
swapped from the performance panel's *Tone map* control (the backtick key;
DESIGN.md [performance panel](../../DESIGN.md#performance-panel)) or with
`?tonemap=<key>` in the URL: `neutral` (the default), `aces`, `agx`,
`reinhard`, `cineon`, `linear` or `greyscale`.  `toneMaps.js` holds them:
three's operators (r187) without their exposure multiply, since the buffer
holds `k·L` already.  The pass's three paths to the screen call
`finalToneMap`, which in the first load is one line, PBR Neutral
(`Atmosphere.js` `DEFAULT_TONE_MAP_GLSL`); the first ask for another map
imports `toneMaps.js`, which swaps that line for every operator, picked by a
`uToneMap` uniform, and the pass recompiles once (`installToneMaps`).  So the
default costs neither bytes nor a branch.  `greyscale` is PBR Neutral's output as its Rec. 709
luminance, to judge brightness apart from hue.

- **Only the final map changes.**  `renderer.toneMapping` stays the scene
  pass's exposure-only `CustomToneMapping`: setting it to one of three's
  operators would clamp the HDR buffer to [0, 1] (they saturate) and take the
  exposure twice.
- **Display-referred content is still `N⁻¹`'d** (below), so under another
  map the stars, the Milky Way's display parts, labels and lines show a
  little off their intended values, and the night sky's light is still added
  after the map in display values.  The overlay pass (labels, orbits, grids)
  is drawn after the tone map and keeps its colours, even in `greyscale`.
- **Linear sRGB around the map** ([colour spaces](#colour-spaces)): the
  inputs decoded, the output encoded after the map, so `aces` and `agx`,
  whose matrices assume linear sRGB primaries, act on what they expect.
- The meter reads the linear composite (`uDebug` 7), not the tone-mapped
  frame, so the exposure doesn't change with the map.
- **The output colour space** has a control beside it (*Output*, or
  `?colorspace=linear`): `SRGBColorSpace`, the app's, sets
  `renderer.outputColorSpace` and the atmosphere pass's `uSrgbOut`, so the
  pass encodes its display values to sRGB in `screenOut`, and three's
  materials drawn to the screen (the overlay pass) encode by three's own
  `colorspace_fragment`.  `LinearSRGBColorSpace` writes the frame
  unencoded, for diagnosis: darker and more contrasty.  The panel had a
  third control, *decode colour textures* (`?decode=1`,
  `js/perf/textureDecode.js`), from when the inputs weren't decoded; it went
  when they were, since a texture's encoding is its data's, not a choice.

### Display-referred content: `N⁻¹`

The stars, galaxy, labels and lines would otherwise go through `N` for the
first time: its toe maps a grey 0.02 to 0.0025, which would thin the star field
and the Milky Way.  So each of those materials converts its output with the
exact inverse of `N`, and the final tone map gives back the value it showed
before:

    q = max(y)                                       (undo the shoulder)
    if q ≥ 0.76:
      q = min(q, 0.999)
      p = 0.52 + 0.0576 / (1 − q);  g = 1 − 1 / (0.15·(p − q) + 1)
      c = (y − g·q) / (1 − g) · p / q
    else c = y
    m = max(min(c), 0)                               (undo the toe)
    offset = m ≥ 0.04 ? 0.04 : 0.4·√m − m
    return c + offset

Under `SrcAlpha` blending (additive stars, alpha-blended labels) the colour is
scaled by alpha after the shader, so the inverse is taken of the premultiplied
colour: `rgb = N⁻¹(rgb·a) / a`.  Over black that is exact; over something else,
and where several overlap, it's close (blending now adds in linear light, then
tone-maps).  Display values of 1 are clamped to 0.999 first (`N⁻¹(0.999)` ≈
58), so a saturated star stays saturated.

One helper, `sceneReferred(material)` in `hdr.js`, does this for any material,
built-in or `ShaderMaterial`: at compile time it renames the shader's `main`
and wraps it, so no shader's own code changes.  A shared uniform switches it
on only while drawing into the HDR buffer: the label overlay, drawn to the
screen after the tone map, gets its values unchanged.

PR B replaced the stars' and the Sun's display values with physical ones; the
labels, lines and grids stay display-referred.

### Blending in linear light

Translucent lit surfaces now blend before the tone map, not after: Earth's
clouds over the ground, and a Cesium layer's crossfade.  That is the
physically right order, and it changes those pixels: a half-covering cloud
(1.5 over 0.1, alpha 0.5) showed 0.50 and now shows `N(0.8)` = 0.76.  It's the
one expected brightening on Earth's disc; measured below.

## The sky in exposure units

The in-scatter LUT gives `x = pRlh·inS.rgb + pMie·inS.a`: the sky's radiance
per unit of solar irradiance at the top of the atmosphere, per steradian.  So
the sky's radiance is `x·E`, with `E = I / d²` the Sun's irradiance at the
planet (`shared.js`: `SUN_LUMINOUS_INTENSITY`, `SUN_LIGHT_DECAY`), and in
exposure units that is `x·E·k`.  When the planet is the exposure target,
`E·k = π·DISPLAY_GAIN` (`exposure.js`), so

    sky = x · E·k                       = π·DISPLAY_GAIN · x   (physical)
    sky = uSunIntensity · x · E·k / (π·DISPLAY_GAIN)           (what we draw)

The second line keeps each body's `sunIntensity` as the knob: it's the sky's
brightness relative to the physical single-scattering value, times
`π·DISPLAY_GAIN` = 4.71.  With the planet as the exposure target the factor
`E·k / (π·DISPLAY_GAIN)` is 1, and the sky gets exactly `S = uSunIntensity·x`
in exposure units, where before it got `1 − e^(−S)` in display units.  From
another body's exposure (the Moon's, looking back at Earth) the factor is the
ratio of the two bodies' irradiances; while exposure eases between targets,
the sky eases with it, as the surface does.

### Worked number: Earth's midday sky

Earth's atmosphere (`earth/index.json`): Rayleigh `β = (5.8, 13.5, 33.1)×10⁻⁶ /m`,
scale height 8 km, so vertical optical depth `τ = (0.046, 0.108, 0.265)`; Mie
`τ ≈ 0.006`.  For the zenith sky with the Sun 45° up (scattering angle 45°,
`pRlh = 3/(16π)·(1 + cos² 45°) = 0.0895`), single scattering gives about
`x ≈ pRlh·τ·e^(−1.2τ)` = (0.0039, 0.0085, 0.017) per steradian.

- **Physical, single scattering:** `π·1.5·x` = (0.018, 0.040, 0.081): luma
  0.039, about 4% of a sunlit white surface (1.5 × cos 45° = 1.06).  A real
  clear sky's zenith is about 15-25% of a sunlit white surface: multiple
  scattering and a real aerosol load (τ ≈ 0.1, not 0.006) make up the rest.
- **Before:** `1 − e^(−30x)` = (0.11, 0.23, 0.40) displayed: luma 0.21.
- **After:** `30x` = (0.12, 0.26, 0.52) in exposure units, `N` of it
  = (0.077, 0.215, 0.476) displayed: luma 0.20, within 4% of before.

So `sunIntensity` 30 keeps its value and the midday sky its brightness.  The
shape of the curve changes: `1 − e^(−S)` rises steeply from 0, while `N` has a
toe, so the dim sky (twilight, `S` ≈ 0.05) comes out about half as bright, and
more saturated (the toe takes more from the weakest channel); the bright limb
and horizon come out a little less red.  That shift is the sky changing model,
not a bug: PR B's metered exposure raises twilight on its own.

`sunIntensity`'s physical value is `π·DISPLAY_GAIN` = 4.71; Earth's 30 was 6.4×
that.  The factor stood in for multiple scattering and aerosols; since the
precompute integrates multiple scattering (composition.md, "Multiple
scattering") Earth's gain was 21, 4.5×, re-fitted to hold its sky's luma,
and the rest was the aerosol load.  Since that load is in the data (τ 0.12
at 550 nm, and the ozone: composition.md, "Earth's air") Earth has the
physical value too, as Mars does: its sky is its air's.  (The worked number
above is the data before, Mie τ 0.006.)

**Every other body has it too** (`exposure.js` `PHYSICAL_SKY_GAIN`, the
default when a body's data gives no `sunIntensity`).  The factor
`E·k / (π·DISPLAY_GAIN)` already carries the Sun's falloff to the body,
so the gain must not fall with distance as well; the outer bodies' gains
from #55 (Jupiter 6 down to Triton 0.6) did, from when `sunIntensity` was
the Sun's light at the body, and counted the inverse square twice: Triton's
haze was 7.9 times too faint, Titan's 4.7.  Venus's 18 and Mercury's 35
went too.  Titan's gain of 1 had been standing in for its haze's
absorption, which its data now holds instead (`mieAlbedo`).  Measurements
in [composition.md, per-body data](atmos/composition.md#per-body-data);
the rings, which reused Saturn's gain, are lit on their own
([rings.md](rings/rings.md#lighting-the-rings-in-exposure-units)).

The eye-adaptation boost kept reading the sky's brightness as `1 − e^(−S)`,
so it behaved exactly as before, until PR B removed it.

## Physical stars

A star is a point: what reaches the eye is an illuminance `E_star`, not a
radiance.  Over the patch it lands in, of solid angle `Ω`, it is the
radiance `E_star / Ω`, and relative to a white Lambertian surface facing the
Sun, whose radiance is `E_sun / π`, that is `π·E_star / (E_sun·Ω)`.  In
exposure units, with `DISPLAY_GAIN` as every surface has it, a star's value is

    value = DISPLAY_GAIN · π · (E_star / E_sun,1AU) / Ω · exposureRelative

`E_star / E_sun,1AU` is the star's illuminance here over the Sun's at 1 AU,
from the catalogue's lumens and the inverse square law (`shaders/stars.vert`;
the Sun's 3.0e28 in those units over 4π AU²); Sirius is 7.9e-11 of the Sun.
`exposureRelative` (`exposure.js`) is the renderer's exposure over Earth's
keyed one, so the value is right at any exposure (the shared
`absoluteUniforms` in `hdr.js`, set every frame).

**The limiting magnitude is the parameter** (`exposure.js`
`LIMITING_MAGNITUDE`, 6.5): the naked eye's at a dark site, dark adapted,
which is the metered exposure's dark-adapted gain (`METER_GAIN_MAX`, 1.13e6
over Earth's keyed exposure, wherever the camera is; below).  A star of that magnitude shows `LIMIT_VALUE` there, 0.034 in
exposure units, 20 of 255 on the screen (`LIMIT_SCREEN`, through Neutral's
toe and sRGB's encoding: [calibrated on the screen](#calibrated-on-the-screen)):
just visible.  Brighter stars have 2.5× more light per magnitude (on a
pixel that is the patch, 6.0 is 37 of 255, 5.0 87, 4.0 149, 3.0 232),
fainter ones less, down into black smoothly (7.0 a dusting at 9, 8 at 1.5
and beyond black): no pop at the limit.  Each magnitude's 2.5× is
compressed by the tone map above 0.76 and by the encoding, and steepened
by the toe below 0.08.  (Before the screen was encoded the dark gain was
4e6 and `LIMIT_VALUE` 0.12, 20 of 255 through the toe alone, and 5.0
showed 110, 4.0 white.)  At any other exposure the limit moves with the gain
(`limitingMagnitude(exposureRelative, starGain)` = 6.5 + 2.5·log10(gain ×
starGain / 1.13e6)): by day, at the keyed exposure, −8.6 (−10 at the 4e6
of before), so only the Sun, the Moon and Venus pass, the same arithmetic at a lower gain; with the
user's star gain (`ThreeUi.setStarMagnitudeOffset(m)`, the `[` and `]` keys
step it by 0.5 mag, as Celestia's do), fainter, as a longer exposure or a
telescope does: a magnitude more is 2.5× every star's light.  The setting is
the offset of the limit from 6.5, 0 by default (`starMagnitude.js`), shown as
"Stars +1.0 mag" and in the link as `sm=` (design/URLs.md).

**The patch** a star's light is spread over follows from the limit: the
solid angle `EYE_PATCH_SR` at which a star at the limit, at the
dark-adapted gain, shows `LIMIT_VALUE` (a star's value is
`DISPLAY_GAIN·π·ratio/Ω·gain`): 7.9e-6 sr, a 9.7 arcmin square, which is
the dark-adapted eye's resolution of a point (rod acuity, ~20/200, 10
arcmin).  That coincidence is why the calibration is physical.  Since the
screen is encoded the patch is the input (`EYE_POINT_RAD`, 9.69′, what
the calibration had given) and the dark gain follows from it, the limit
and `LIMIT_SCREEN` ([calibrated on the screen](#calibrated-on-the-screen)).
The patch is that, or a pixel where a pixel is coarser: a 1080 px screen at
45° has 2.5′ pixels, a 300 px test viewport 9′: per pixel alone the
screen would show every star 13× brighter than the test render, and the
whole Hipparcos catalogue (to magnitude 9-12) as white dots.  With the patch the two agree, and the
sky's depth is set by the exposure, not the display.

**The sprite is the eye's image of a point** ([#235](https://github.com/celestiary/web/issues/235)):
a pooled core, and the eye's own point spread function outside it.  The
core is the patch's pixels carrying the pooled light, `L × patch²`, over a
Gaussian kernel (`shaders/stars.frag`) a quarter of the patch wide (σ =
patch/4: 1 px on a 1080 px screen, 2 px at 2160, never under 0.6 px),
whose sum, 2πσ², is 0.39 patch², so the kernel's peak is 2.5 L
(`STAR_PEAK_OVER_RADIANCE`): narrower than the patch, as a point's spread
on the retina is narrower than the rods' pool, which detects rather than
blurs; and the light stays above the tone map's toe (quadratic under
0.08) instead of dying in it across a wide halo.  So a limit star peaks
at 0.086 on a screen, 61 of 255 (0.3, 68, before the encoding), with its
skirt falling into the toe.  On a viewport so coarse that the pixel is the
patch (the 300 px test render: a 9′ pixel) a star under white is the one
pixel it falls in at L, flat,
wherever it falls, so the limit star reads `LIMIT_VALUE` exactly, and
the screen's 2.5 L is the one difference between the two.  The **wing**
is the eye's PSF, the CIE total glare equation (`sun/glare.js` `eyePsf`;
Vos & van den Berg 1999, CIE 135/1999; CIE 146/2002; Vos 2003): per
steradian of the light at the eye, two lobes of the optics (0.0046° and
0.045° wide, holding 0.95 of a point's light) and the scattered light
(0.1° and out, the rest), the same equation whose outer part (the
general disability-glare equation, 0.1° to 100°) draws the Sun's veil
([Sun.md, glare](Sun.md#glare)).  The pool's radius is half the patch,
4.8′ (`STAR_POOL_RADIUS_DEG`): inside it the PSF's light is the core
(the pool holds 0.58 of a point's light with the window below:
`STAR_CORE_SHARE`), and from it out the wing is drawn, `value × Ω_patch /
0.58 × eyePsf(θ)`, windowed in from half the pool's radius to all of it,
θ the pixel's angle from the star in the eye's own degrees (through a
telescope's field, the sky angle times the magnification).  The pooled
light is what the limit is calibrated on, so `value` stays the pooled
radiance, the star's whole light is that over the pool's share, and the
wing carries the rest: the core's pixels sum to the pooled light and the
wing's to 0.42 of the whole, as before the whole kernel summed to the
pooled light.  A star's saturated core and its halo are then as wide as
the eye's PSF makes them at that light, and nothing else: where the wing
passes white (0.76, the tone map's shoulder) is the white core, growing
as the cube root of the light while the 0.045° lobe's θ^-3 tail sets it
(Sirius at the dark gain on a 1080 px screen: 5.8 px, 0.24°; Vega 3.6 px;
magnitude 2 2 px; magnitude 4 0.5 px; 9, 6, 3 and none at the 4e6 of
before the encoding, every value being 3.54 times higher) and as its square root further out,
where the scattered light's θ^-2 takes over, with the halo falling off
from it by the same function: a star ten times brighter has a white core
2.15 times wider, so the brightness order shows at every setting.  The
quad is sized from where the core falls under `VISIBLE_VALUE` (0.004, a
third of a screen step: it rounds to black) or the wing under
`STAR_WING_FLOOR` (0.0028: about the dark-adapted eye's own threshold for
a feature of 20-60′ over a dark sky, `eye.js` `thresholdContrast`, 0.3-0.5
of the sky's 0.0072 at the dark gain, so it moves with that gain: 0.01 at
4e6; 0.17 of 255 on the screen alone; the wing drawn to a display step was
2.6 times the fragments and invisible past this), plus a pixel, to the
GPU's point-size range (`STAR_MAX_SIZE_PX`, 160, held to
`ALIASED_POINT_SIZE_RANGE` by `ThreeUi._setObserverUniforms`): a mag 6
star is a 9 px quad (its wing over the floor to 3.7 px), Sirius 88 px, and an edge window in the
fragment shader takes the kernel to zero inside the quad, so a star is
round at every exposure.  At `sm=+2` Sirius's wing reaches the quad and
is windowed off there; at `sm=+4` the brightest few stars' wings pass it
(190 px) and the quad holds them.  The Sun's point has no
wing: its glare pass draws the veil ([Sun.md](Sun.md#glare)), from any
distance since this change (it was culled with the disc's LOD beyond
4.65 AU), and a wing on the point would count it twice.

The second cut grew the kernel's σ 0.75 px per decade of light over white
(bloom) and held the saturated core to two patches (the glare cap): an ad
hoc law, and at `sm=+2` every star to magnitude 5 was a saturated disc
and every star brighter than magnitude 1 the same 16 px disc (measured
below: r128 8.3-9.4 px from magnitude 0 to 4 at `sm=+4`).  Its reason was
the first cut's, whose quad grew 3 px per decade with σ a quarter of it,
so that at a high gain the Gaussian was over white out to the quad's
edge and the brightest stars, and the Sun from Pluto, drew as squares
(the user's preview).  A texture (`star_glow.png`) did this before that,
and lost two magnitudes: its flat core is 6% of the sprite's half-width,
so a 2 px sprite sampled it at 0.06 and a 4 px one at 0.27, and mipmaps
flattened a 3 px sprite's peak to a third of the core (a star of
magnitude 4 reached 10 of 255 where the arithmetic gave 97).  Before
that the sprite was sized by the catalogue's radius, which spread Deneb
over 110 px; and `4π·d²` in metres overflowed float32 past 550 ly and
zeroed every star beyond.  **A resolved disc is no point**: the sprite's
light fades by (patch/θ)² once the star's disc, θ = 2r/d, outgrows the
patch, so the Sun's mesh and a halo take over from the point within a
few AU (from Earth, 0.1 of it).  Values are clamped to what the
half-float buffer holds (`HDR_MAX_VALUE`, 6e4).

**What `sm=` is.**  The star setting multiplies every star's light by
10^(0.4·sm): it is the instrument's sensitivity, a longer exposure or
more aperture ([the instrument](#the-instrument)), and the one thing in
the sky it can be.  More light reveals fainter stars and, by the same
PSF, widens the bright ones' white cores and halos: that is what a long
exposure does to Sirius on a sensor, and what binoculars do to it in the
eye.  A sensitivity that revealed fainter stars without touching the
bright ones would be a change of the observer's threshold, and on a
display whose black and white are fixed, that is the same gain under a
compressive response (the eye's own, Stevens's power law for point
sources); it is not drawn, since the stars would then no longer be their
light in the buffer.  The sizes it gives are in the table below.

**Sub-pixel light.**  A star is drawn where it projects, to the
fraction of a pixel (`gl_PointSize` is fractional and `gl_PointCoord`
measures from the point's true centre), and its light is the sum of its
pixels: a Gaussian of σ ≥ 0.6 px point-sampled at pixel centres sums to
within 0.2% of its integral at any offset (Poisson's summation: the
error is 2·e^(−2π²σ²)), so the light is conserved as the star moves
between pixels and nothing is lost or gained with the offset.  The one
pixel of the coarse viewport is the pixel whose centre is within half a
pixel of the star on both axes (its square: a disc of radius 0.5 missed a
star at a pixel's corner, 0.71 px from the centre, which then had no
core at all).  The wing's lobe is steep over the first pixels (at 960×540
a pixel is 5′, the lobe's width 2.7′), and point-sampled there its sum
moves 1-2% with the offset.  No box integration (an erf kernel) is
needed for the core: it would make each pixel's value the exact
integral, which changes the peak's dependence on the offset not at all
(a σ = 0.6 Gaussian integrated over its centre pixel is 0.35 of the light
centred and 0.21 at a corner, as the point samples are 0.44 and 0.22),
and the sum is already conserved.  There are no mipmaps to flatten
anything: the kernel is analytic.  Measured below: the summed light and
the peak across offsets in steps of an eighth of a pixel, and frame to
frame while turning at a tenth of a pixel a frame.

**Measured for #235**, before the screen was encoded and the dark gain
came down to 1.13e6 (SwiftShader, labels, orbits and the galaxy off,
the Sun's glare pass off, the frame held at the dark gain, `main` at
425e61f against this change; the probes read the HDR buffer as floats
and the display as bytes in one task).  Sizes: the radius, as a mean over
8 directions, where the display's luma is at least 128 of 255 (the white
core) and 10 (the visible star), for named stars in the Sirius field at
1920×1080 (a 2.5′ pixel):

| Star (V) | `sm=0` before → after, r128 / r10 px | `sm=+2` | `sm=+4` |
|---|---|---|---|
| Sirius (−1.44) | 7.9 / 9.6 → 9.6 / 20.2 | 8.4 / 10.9 → 19.7 / 42.0 | 9.4 / 12.6 → 46.4 / 59.9 (the quad) |
| Rigel (0.19) | 6.6 / 8.3 → 6.4 / 12.5 | 8.3 / 10.4 → 12.0 / 24.9 | 8.8 / 12.4 → 25.8 / 54.5 |
| Adara (1.50) | 4.1 / 5.9 → 3.9 / 7.8 | 6.9 / 9.0 → 7.4 / 18.2 | 8.4 / 20.7 → 21.2 / 52.3 |
| Mirzam (1.98) | 3.6 / 5.3 → 3.2 / 6.7 | 6.6 / 8.9 → 6.8 / 13.0 | 9.1 / 12.0 → 13.3 / 43.3 |
| Furud (3.02) | 2.6 / 4.1 → 2.6 / 4.5 | 5.0 / 6.9 → 4.3 / 10.1 | 9.1 / 12.7 → 11.4 / 29.8 |
| μ Eri (4.02) | 1.9 / 3.4 → 2.0 / 3.5 | 4.3 / 6.1 → 3.5 / 9.4 | 8.3 / 11.2 → 8.4 / 16.1 |
| HIP 29735 (5.00) | 0.8 / 2.1 → 1.3 / 2.6 | 2.8 / 4.4 → 2.6 / 5.2 | 5.8 / 7.9 → 5.6 / 16.1 |
| HIP 43726 (6.01) | 0.3 / 1.8 → 0.3 / 2.2 | 2.1 / 3.4 → 2.1 / 3.9 | 4.6 / 7.1 → 3.9 / 11.8 |

At the eye's setting the stars from magnitude 1 to 6 are as they were
(their white cores within half a pixel, their halos a pixel or two
wider), and Sirius's core is the function's 9.6 px where the cap held it
at 8, in a halo twice as wide.  At `sm=+4` the old law had every star
from magnitude 0 to 4 the same 8-9 px disc (the cap) and the new one
46, 26, 21, 13, 11, 8.4, 5.6, 3.9 px: the brightness order, and the
brightest stars as wide as a 40-fold exposure makes them.  Sirius's
light within 2.5° at `sm=0` is 1.72 times the pooled core's (4,798
against 1,630 in the buffer's sum: the wing's 0.42 of the whole over the
core's 0.58), the same for every star.

Light against the sub-pixel offset (the camera yawed in eighths of a
pixel over two pixels; a star's light summed within 10 px of it in the
HDR buffer, and its brightest pixel): the standard deviation over the
mean, before → after.

| Viewport, star | Sum | Peak |
|---|---|---|
| 960×540 (σ 0.6 px), mag 1.25 | 0.08% → 0.28% | 1.2% → 6.4% |
| 960×540, mag 3.05 | 0.13% → 0.45% | 5.2% → 7.4% |
| 960×540, mag 5.0 | 1.8% → 1.3% | 9.8% → 7.0% |
| 960×540, mag 6.0 | 0.07% → 0.31% | 11% → 8.3% |
| 960×540, mag 6.43 | 0.9% → 1.0% | 10% → 6.5% |
| 480×300 (the pixel is the patch), mag 1.25 | 0.33% → 1.8% | 2.7% → 12% |
| 480×300, mag 3.05 | 1.7% → 1.6% | 5.9% → 8.7% |
| 480×300, mag 4.01 (flat) | 0.14% → 1.2% | 0.14% → 0.14% |
| 480×300, mag 4.79 (flat) | 2.2% → 2.0% | 0.2% → 0.2% |

Turning at a tenth of a pixel a frame over 40 frames (960×540) the sums
move 0.3-1.3% frame to frame (before 0.1-1.7%) and the peaks 6-8%
(before 1.4-11%): no more shimmer than before, and the summed light of a
bright star, which the bloom's wide σ had held to 0.1%, moves 0.3%
with the wing sampled over the pixel (point-sampled it moved 1-2%, and
5-10% on the 300 px viewport).  The brightest stars' peaks move more
than before (their σ is 0.6 px, not the bloom's 2-3) and are saturated
on screen either way; a faint star's peak moves as it did, 7-10%, the
0.6 px Gaussian's own.

Star counts (the Vega field at 480×300, the step on screen over what's
under each star 10 of 255 or more; visible / in view, with Gaia's
points): at `sm=0` 583 / 586 of the 6.5 bin (before 570), 333 / 333 of
6.0, 364 / 980 of 7.0 (337), the limit where it was; at `sm=+2` 4,790 /
4,791 of 8.5 (4,736) and 6,312 / 8,002 of 9.0 (5,809); at `sm=+4`
29,775 / 29,775 of 10.5.  The one-pixel sprite's own pixel was lost for
11% of the magnitude 6 stars and 1 in 9 of magnitude 5 on the way
(PLAYBOOK, "A point's own pixel"), which the half-open window fixed.

Cost: the quads' fragments over the stars a 45° field holds at 1080p
(to the limit plus Gaia's margin), old law → new: `sm=0` 0.4M → 0.4M
(×1.09, 8,255 stars), `sm=+2` 1.3M → 1.7M (×1.27, 20,642), `sm=+4` 6.8M →
10.0M (×1.47, 94,576; a magnitude 10 star's quad 9 px, Sirius's 160).
The fragment shader evaluates the PSF once per fragment and four times
within 3 px of the star.  SwiftShader can't time a GPU: the M2 at
`?perf=1` is the check.

**What veils the stars** (480×300, the glare pass on, each view held
25 s after the meter settled, Gaia's tiles loaded; "stars" is the count
to magnitude 6.5 whose step on screen is 10 of 255 or more, over the
count in view; the veil is the CIE equation at the view axis for the
Sun's illuminance there, the solid line of `glareFunction` times the
field weight).  The brief asked where the stars are suppressed by other
lights, and whether each is physical:

| View | The Sun | Veil at the axis | Gain, before → after | Stars, before → after | Physical? |
|---|---|---|---|---|---|
| Dark sky, 4.7 AU, away from the Sun | 146° off, 0.11° across | 0 (past the field) | 4.0e6 → 4.0e6 | 721/721 → 721/721 | yes: the dark gain, the whole 6.5 bin |
| The Moon from 20,000 km over Earth's night side, Earth 73° off | 106° off, behind the gaze | 0 | 26.6 → 3.99e6 | 0/693 → 710/711 | **fixed**: the pass faded per pixel from the Sun, so a Sun 106° behind the gaze veiled a frame whose far edge was 80° from it; the fade is by the gaze now ([Sun.md](Sun.md#glare)) |
| The same, Earth 146° off | 104° off | 0 | 26.3 → 3.99e6 | 0/690 → 707/707 | **fixed**, the same |
| The same, Earth 99° off, the Sun behind it | 99° off, hidden by Earth | 0 (its visible fraction 0) | 3.99e6 → 3.99e6 | 695/695 → 695/695 | yes |
| The same, Earth 30° off, its lit disc 19% of the frame | 102° off | 0 | 1.00 → 1.00 | 0/682 → 0/682 | yes: a sunlit Earth in the field is daylight; the meter's sunlit-body anchor |
| From Jupiter, 5.3 AU, away from the Sun | 103° off | 0 | 1.42e5 → 1.42e5 | 449/449 → 449/449 | yes: the whole bin at the gain Jupiter's lit limb allows |
| Jupiter's lit disc 11.5% of the frame | 167° off | 0 | 1.00 → 1.00 | 0/560 → 0/560 | yes in kind: a sunlit planet over a tenth of the field (800 cd/m² at 5 AU) is a daylit scene to the meter; the eye beside it would still make out the brightest stars, which a global exposure can't (below) |
| From Pluto, 36 AU, away from the Sun | 163° off | 0 | 3,150 → 3,150 | 577/577 → 577/577 | yes: Pluto's sunlit disc sets the gain; every star to 6.5 is on screen at it |
| 1 AU, the Sun 10° off the axis, in the frame | 10° off, 0.53° across | 9,000 cd/m² (a daytime sky's) | 1.00 → 1.00 | 0/384 → 0/384 | yes, before and after (within the LOD's 4.65 AU the pass drew) |
| Pluto, 39 AU, the Sun 15° off, in the frame | 15° off, 0.02° across, magnitude −18.7 | 2.6 cd/m² (civil twilight's), 380 at 1° | 4.0e6 → 530 | 392/394 → 0/392 | **fixed in kind**: the LOD's far level culled the pass past 4.65 AU, so the Sun from Pluto, 250 full Moons, veiled nothing and a dark site's star field stood 15° from it.  In degree the meter is harsher than the eye: it keys on the frame's brightest 2%, the veil within a few degrees of the Sun (hundreds of cd/m²), where an eye looking 15° away adapts to the 2.6 cd/m² there and would hold stars to about magnitude 0-1 (the threshold against a background rising as its square root below 1 cd/m²: Crumey 2014) |
| Pluto, the Sun 60° off, out of the frame | 60° off | 0.30 cd/m² (a moonlit landscape's); 1.1 at the frame's near edge, 27° | 4.0e6 → 2.1e4 | 597/597 → 4/584 | **fixed in kind**: the brightest four stars stay, as against a bright twilight sky; the eye at 0.3-1 cd/m² would reach about magnitude 2 (the same law), the meter's gain is a magnitude or so short |
| Pluto, the Sun 120° off | 120° off, behind the gaze | 0 | 4.0e6 → 4.0e6 | 590/590 → 590/590 | yes: the eye's field ends at 100°; no veil, the dark gain |
| 5 AU, the Sun 60° off, out of the frame | 60° off, 0.1° across | 19 cd/m² (civil twilight's); 70 at the frame's near edge | 4.0e6 → 340 | 597/597 → 0/584 | **fixed in kind**: with the Sun in the eye at Jupiter's distance no star shows, as astronauts report; the eye's limit would be about magnitude −1 to 0 (Venus, Jupiter), the meter's −3.7, by the same global-exposure margin |

So the stars are suppressed by three things.  A sunlit body's surface in
the frame (Earth, Jupiter, the Moon's disc when it is more than a few
pixels), which the meter anchors on as a camera would and the eye does
too, at a tenth of the field; the sky's own light (the section after
this); and the Sun's veil, which was missing past 4.65 AU and reached
past the eye's field, both fixed.  What is left is in degree, not kind:
the meter is one exposure for the frame, keyed on its brightest 2%, and
with the Sun's glare in the frame that is the veil beside the Sun, not
the sky where the user looks, so the limit near the Sun is 2-3
magnitudes harsher than a dark-adapted eye's local adaptation would
make it.  A local adaptation (the gaze's own patch metered, or the
veil subtracted from the key) is the physical fix and a change to the
meter, not the stars: on #109's list.  The Moon's and the planets' own
glare (the same equation round their discs, which would veil the stars
beside a full Moon as it does in the sky) is there too; the brief's
"a star beside the Moon" view is measured below, and the Moon's disc,
0.55° across, does not anchor the meter from 20,000 km (the view with
Earth 99° off: the dark gain, the whole bin).

Frames: `screens/stars-235/veil-*.png` (the Moon view before and after,
and the Sun from Pluto at 15° and 60°, and from 5 AU at 60°, after).

**Every star sits on the far-plane boundary** unless pulled inside.  The
camera's far plane is six galaxy radii and its near plane metres, so the
projection's (f + n) / (f − n) is 1 in float32 and a star's clip z is
d − 2n, which rounds to d = w for any star.  A GPU whose perspective
divide is an approximate reciprocal lands z / w on either side of 1 by
the bits of w, and the star is clipped or not with the camera's
position: Alnilam gone at one yaw and back at the next on the user's
M2, while SwiftShader, which divides exactly, drew it at both.
`stars.vert` pulls z to `FAR_PLANE_INSIDE` × w (1 − 1e-6: 8 ulps of 1,
8 steps of the 24-bit depth buffer): still behind every planet that was
in front (only one past 8 AU, a sub-pixel point, shares the stars'
depth), and over the Milky Way, which pins its z to the far plane.
`starClipZ` (`exposure.js`) replays the float32 arithmetic for tests.

**Nor a square of d, even one the compiler makes.**  With the pull-in
in, the user's M2 still lost Alnilam (1,977 ly) within about 9° of the
view axis, with its lumens and sprite ordinary and nothing in front of
it (`starProbe`: ulpsInside 8.9), and on #162's preview lost Thabit and
Na'ir al Saif as the camera backed along the line to Orion past 1,950 ly
from each (at 0.979 and 1.011 of 2^64 m along the view axis for Thabit,
0.993 and 1.005 for Na'ir al Saif).  2^64 m is sqrt(FLT_MAX): a square
of a distance in metres past it is Inf in float32.  The source squared
no metres: E = (lumens·1e-18) / (4π·(z·1e-9)²), z the distance along the
view axis.  But under fast math, which ANGLE's Metal backend compiles
with, a compiler may reassociate and cancel the constant scales, to
lumens / z² × 1/4π, and z² is Inf past 2^64 m: E = 0, a black star.
SwiftShader computes the source as written and drew every one.  Swapping
that folded form into `stars.vert` reproduces the user's frames on
SwiftShader exactly: Alnilam black from 0° to 9° off the axis and back
at 10°, Aludra and the Garnet Star black at the centre, Deneb (1,412 ly
in the catalogue) untouched, and in the user's four steps Thabit and
Na'ir al Saif black where they vanished and nowhere else.  `stars.vert`
now takes the inverse square in logs, `exp2(log2(lumens·1e-18 / 4π) −
2·log2(d_Gm))`, past a `max()` that keeps the scale from being folded
through: no algebra makes a square of d from that.  It renders
identically on SwiftShader (the same peaks and pixel counts at the
user's views and at Alnilam, Deneb, Aludra and the Garnet Star centred).
Nothing else in `stars.vert` squares or dots a vector in metres.  The
wide lines' lengths and the labels' directions, which did (`length()`,
`normalize()`: sqrt and rsqrt of a dot), now go through `safeLength` and
`safeNormalize` (`rte.js` `SAFE_LENGTH_GLSL`): the largest component out
first, through `clamp()`, which no fold passes through.  And as a
precaution, the stars' and the Milky Way's clip coordinates leave their
shaders divided through to w = 1 (`clipToW1`, as `wideLines.js`), so no
GPU's own arithmetic after the shader meets a clip w in metres past
2^64; that alone didn't bring Alnilam back.  7,002 of the catalogue's
106,748 stars are past 2^64 m from the Sun (Alnilam, Aludra, Na'ir al
Saif, Thabit, the Garnet Star; the farthest 11,649 ly), and from a
camera elsewhere a different set.  `starClip.test.js` replays the
source as written, as folded and in logs in float32, over the whole
catalogue from cameras out to 100 ly and over the user's four steps.

**Measured** (a probe projects every catalogue star, computes its
apparent magnitude and reads its pixel): the night sky from the outback
at 4e6 shows 234 stars over 10 of 255 to magnitude 6.5 in the 45° field
(of its 2,665 catalogue stars: 55 of 102 in the 6.0 bin at a mean of 17,
36 of 166 in the 6.5 bin at 10), the deep-space field 410 (read at 3.1e6
of its 4e6, still rising); a dark site's 2,500 stars above the horizon
to 6.5 are about 150-270 in such a field.  Rendered peaks are 0.6-0.8 of
the arithmetic (a 1 px point straddling pixels).  All 106,747 catalogue
stars are drawn (`renderer.info`), none culled.  The ceiling was set by
this star, not by a luminance: 3e6 put the limit at 6.0, 1e7 at 7.5 (×4
in light near the toe is ×8 on screen).

**Per body**, with the dark end absolute and the quarter-patch kernel
(the same probe, 480×300 at 45°, each view 60° up and away from the Sun
from 2-4 radii over the body, settled at the dark gain): the absolute
gain is 4e6 everywhere, and a mag 6 star is the one pixel it falls in
at 0.16-0.19 in exposure units (the test viewport's pixel is the patch),
from Mercury to Pluto.  92-94% of the stars to 6.5 in view render at 10
of 255 or more in every field (the rest straddle the frame's edge or sit
under a brighter star), against 28% at Mercury and 100% at Jupiter and
Pluto in the first cut, when the gain followed the keyed exposure (0.45×
Earth's at Mercury, 37× at Pluto, under the old 1/d^1.01 falloff), and 57-65% with the second cut's
σ = 0.4 × patch, whose sub-pixel Gaussian lost up to 5× of a faint
star's peak with where it fell.

The "keyed / Earth's" column is the old 1/d^1.01 falloff's; by the inverse
square (Planet.md, [the Sun's light](Planet.md#the-suns-light-the-inverse-square))
it is about 0.15 at Mercury, 2.4 at Mars, 27 at Jupiter and 1,560 at
Pluto.  The absolute gain, and so the star counts, don't depend on it.

| From | Keyed / Earth's | Absolute gain | Stars ≥ 10 of 255 to 6.5 (to 6.0) / in view | First cut (7cb678a): rendered / in view, at | σ = 0.4 × patch (cc83a76) |
|---|---|---|---|---|---|
| Mercury | 0.45 | 4.00e6 | 1,015 (666) / 1,088 | 285 / 1,006 at 1.8e6 | 687 |
| Earth | 1.00 | 3.98e6 | 897 (528) / 975 | 663 / 975 at 4.0e6 | 559 |
| Mars | 1.57 | 3.98e6 | 1,230 (784) / 1,336 | 691 / 728 at 6.3e6 | 855 |
| Jupiter | 5.4 | 3.98e6 | 710 (421) / 764 | 769 / 770 at 2.2e7 | 442 |
| Pluto | 36.9 | 4.00e6 | 793 (490) / 844 | 1,239 / 1,239 at 5.8e7 | 522 |
| Earth's surface at night, Sun −35°, 50° up | 1.02 | 3.99e6 | 314 (221) / 425 | 234 | 206 |
| Deep space, 4.7 AU, away from the Sun | 1.00 | 3.98e6 | 718 (446) / 768 | 410 | 447 |
| The user's Pluto star field (its permalink) | 36.9 | 4.00e6 | 1,477 (911) / 1,579 | — | 1,033 / 1,579 |

At 1080p (a 4 px patch, σ = 1 px) the deep-space field holds 822 of its
823 stars to 6.5 and the night field 380 of 481: a mag 6 star is an 8 px
quad peaking at 0.42-0.49, about 100 of 255, and a mag 2 star a 16 px
quad with a round 5-6 px saturated core (0.73-0.83 of its bounding box;
a disc fills 0.785, a square 1).  **The Sun from Pluto** (the user's permalink at 11.3 Tm, 480×300, its
point centred): its disc is 0.4′, under a pixel, so the sprite is all of
it: a round saturated core of 29×23 px, 0.92 of its circle, in a halo of
radius 24-35 px (a 59 px quad), at a metered gain its own highlight caps
near 1,500-2,000 over the keyed exposure (5e4 absolute), with 394 stars
to 6.5 beside it; the first cut drew it as a 64 px square.  In the user's
star-field permalink Sirius renders 234 at its centre with a saturated
8×8 px core that fills 0.77 of its bounding box inside a 5 px halo.

**The Sun's disc** (`star-shaders.js`) is `DISPLAY_GAIN / θ²` on average over
the disc, its limb darkening divided by its mean and its granulation,
spots and faculae a blackbody's at each fragment's temperature (every
star's disc is that times its surface brightness over the Sun's, its
luminance, not σT⁴: [Stars.md](Stars.md); a catalogue star travelled to
is drawn so and metered as the Sun is),
θ its angular radius from 1 AU: 69,357 at Earth's
keyed exposure, through the luminous shoulder (`hdr.js`
`luminousShoulder`: itself to 3e4, then compressed toward 5e4, at most
it), as its limb glow (`newAtmosphere`, held to the 1e4 the buffer has
left over that) is, so the texture's granulation and limb darkening
survive in the buffer at any exposure and the disc and its glow, which
add where the depth buffer can't tell the rim from the shell 0.07 radii
behind it (from 71 Gm its resolution is 5e8 m), sum to at most 6e4,
under half-float's 65,504 (over it a value is Inf, NaN once sampled, a
black pixel: with the disc at 6e4 and the glow at 2e4 the rim's red
channel overflowed, 29 pixels round the disc).  The shell now skips
what lies behind the disc (a ray test in its shader: [Stars.md, the limb
glow](Stars.md#the-limb-glow)), which also took out the glow's blocks
through the limb from 1 AU at a narrow field.  The Sun's point sprite
adds on the disc's pixels too, and wasn't "single digits at most there":
from the ground at a 45° field (the disc 3 px across) the disc's centre
was 49,980 in red and the point, held only to 6e4 on its luminance, added
18,000, NaN on SwiftShader and black on the user's screen.  A sprite over
a disc that its Star's LOD may draw (the Sun's; any star within a thousand
radii, 2e-3 rad across) is now held to `LUMINOUS_GLOW_MAX` on its
brightest channel (`stars.vert` `DISC_SHARE_MAX`, `discDrawn`), and has
no wing (its glare pass is its veil); any other sprite's cap, 6e4, is on
its brightest channel too (a colour at luminance 1 has red 1.11 for the
Sun, 1.75 at 3000 K).  The shoulder is the fix
for the top of half-float, not a stopgap
([pre-exposure](#pre-exposure), [#157](https://github.com/celestiary/web/issues/157)):
the buffer holds the disc at the frame's gain, and in a dark-adapted
frame with the Sun a small disc or a point in it the disc is 1e9 over
white, physically, which no buffer holds; the tone map's rule that a
non-finite input shows as the white point is the second line.  At the
keyed exposure the disc is white; the metered exposure brings it down
to show the granulation (rule 6 below).  **The black disc inside a
bright limb** the user saw on zooming in, and every SwiftShader render
of the disc, which was taken for a SwiftShader limitation, was neither
overflow nor SwiftShader: the disc's noise took its time from
log(1 + elapsed × 8e-7) with elapsed the simulated time since the app
started, NaN once that is 21 minutes in the past, every permalink with a
past `t=`.  The linear readback showed the disc NaN with its base at 0.6
as at 6e4.  `Star.js` `noiseTime` is finite for any time now, and the
tone map maps a non-finite input to the white point, never black.  The
ring of white dots round the disc, one per segment of the glow shell,
was the shell's `pow(dotP, 1.1)` of a negative normal dot at the
silhouette's vertices, NaN, which the clamp on its output turned into
the ceiling on a GPU whose `min` drops the NaN; `dotP` is floored at 0.

**The Milky Way** ([MilkyWay.md](MilkyWay.md), #99) is its integrated
light: a luminosity density from published structural models, 2.5e10 L☉
in all, ray-marched with its dust.  A column of 1 L☉/kpc² along the line
of sight is DISPLAY_GAIN·π·(AU/kpc)² in exposure units at Earth's keyed
exposure (`galaxyModel.js` `VALUE_PER_LSUN_KPC2`): the Sun's light at 1 AU
over the column's, per steradian, as a star's is over its patch.  1 L☉/pc²
(26.4 mag/arcsec² in V) is 1.1e-10.  From the Sun the poles are 23.8
mag/arcsec², 1.2e-9 (the integrated starlight there is 23.5-24), and the
band 21-22.6, 0.3-1.7e-8: at the dark-adapted gain 0.005 and 0.01-0.07, in
the tone map's toe, so the band barely showed.  That was the eye's
calibration for extended light, not the galaxy's: [the eye and extended
light](#the-eye-and-extended-light) is the fix, with the night sky's own
light.  The catalogue's stars are part of that light near the Sun, and the
march now leaves their share out (MilkyWay.md, "Double counting"): from
the Sun the diffuse light is 24.6-24.7 at the poles, the points making up
the rest.  From outside, the bulge face-on is 6e-8, and the meter frames
it as a photograph (rule 10 below).

### A telescope's field

**A field narrower than the naked eye's is a telescope's** (#192): 45°
(`INITIAL_FOV`) is the eye's, and a field of φ magnifies it by
M = tan(22.5°) / tan(φ/2) (`exposure.js` `fieldMagnification`, the far
point's `fovScale` inverted): 52 at 0.91°, 76 at 0.63°.  The eye's patch
is 10′ on the screen, which is 10′/M on the sky (`eyePatchRad`), and
that is where a star's light lands.  So a star keeps its size on screen
(3 px over 879, σ 0.75 px, as at 45°) and its light rises over a
surface's by M², while a surface's radiance stays as it is, as through
a telescope whose exit pupil fills the dark-adapted eye's 7 mm: its
aperture is then 7 mm × M, and its limiting magnitude
6.5 + 5·log10(M) is the textbook one (the dark-adapted limit 15.1 at
0.91°, past the catalogue's ~12).  Wider than 45° the patch stays 10′.

Before, the patch stayed 10′ on the sky at every field: at 0.91° over
879 px that's 161 px, so a star was a Gaussian 40 px wide whose peak was
1/2,700 of its peak at 45°.  No star showed through a telescope's field,
whatever the exposure: #192's photos show two field stars by Jupiter and
celestiary none.

The light is the same either way: a star's light summed over its pixels
is its illuminance over a pixel's solid angle (`value × patchPx²`), the
same scale as a surface's radiance summed over its pixels, so a star and a
disc compare as they do in a photograph.  The meter is unchanged: a
resolved sunlit body in the frame (the Moon in #192's views) still
anchors it, and through a telescope's field the stars and Jupiter's
moons need the exposure raised over that (the EV control, `ev=`), as a
camera needs a longer exposure than the Moon's to show them.

The limiting magnitude follows the field (`limitingMagnitude(gain,
starGain, fov, heightPx)`: 5·log10 of the patch's shrinking, or the
pixel where a pixel is coarser), and `starsDebug` and
`ThreeUi.limitingMagnitude()` report it so.  Without the field they
read −7.1 at #198's 0.44° view of HIP 46635, where the limit was 3.1
(4.5 since the screen is encoded and the dark gain 3.54 times lower).

### The instrument

What the star field takes from the observer lives in one module,
`observer/instrument.js` ([#235](https://github.com/celestiary/web/issues/235)),
whose instances are the naked eye, dark adapted (`NAKED_EYE`), the
app's observer, a camera (`CAMERA`, the user's other observer: the eye's
star field with a lens's glare round the Sun), and Rubin's camera (`RUBIN`, [#337](https://github.com/celestiary/web/issues/337)),
which the Rubin app makes the observer while it runs.  The
seam is there so that binoculars, a telescope or a camera can be another
instance, with brightness and image size separate by construction: the
light an instrument collects sets what it detects, its point spread
function sets what a point looks like, and neither sets the other.  An
instrument is:

- **a collecting area** over the dark-adapted eye's 7 mm pupil and an
  **integration time** over the eye's 0.1 s, which together are the gain
  on every point's light over the naked eye's (`instrumentStarGain`); the
  user's `sm=` is a sensitivity in magnitudes on top of it, so `starGain`
  = area × time × 10^(0.4·sm), 1 for the eye at 0;
- **a detection threshold**: the limiting magnitude at the dark gain
  (6.5), what a star at it shows (`limitValue`, 0.034: `LIMIT_SCREEN`,
  20 of 255, through the output transform), and the detector's pool round
  a point (`EYE_PATCH_SR`, the rods' 10′), from which the gain the
  instrument reaches in the dark follows (1.13e6, the meter's ceiling:
  the derivation above);
- **a PSF**: the pool's radius in the instrument's own angle (4.8′),
  within which a point's light is pooled and drawn as the core; the
  PSF's share within it (0.58); the wing, the scattering round a point
  per steradian by the angle from it (the CIE total glare equation for
  the eye), which is the veil round a bright star; and the glare, the
  same scattering round a resolved disc (the general equation, 0.1° to
  100°), which the Sun's pass draws ([Sun.md](Sun.md#glare));
- **an adaptation**: how fast its exposure follows the light, the metered
  gain's time constants up (0.75 s) and down (0.15 s) and the exposure's
  own (0.25 s) ([metered exposure](#metered-exposure), rule 9).  The
  scene's light doesn't change with how fast the eye or camera looking at
  it adapts, so these are the observer's, where #236 puts the rest of it;
- **a field range**, for optics that have one: the widest field
  (`fieldMaxDeg`), a detector pixel on the sky (`pixelScaleArcsec`) and,
  where it differs, what it resolves (`resolutionArcsec`, a telescope's
  seeing).  The narrowest field is where one detector pixel is one screen
  pixel, `pixelScaleArcsec × h` for a canvas `h` device pixels high
  (`instrumentFieldRange`): Rubin's 0.2″ pixels give 200″ on a 1,000 px
  canvas, and its widest is 3.5°.  The naked eye has none (null): its
  field is free, the zoom a virtual telescope's
  ([Rubin.md, the optics](rubin/Rubin.md#the-optics)).

`exposure.js` keeps the names the calibration is written in
(`LIMITING_MAGNITUDE`, `LIMIT_VALUE`, `EYE_PATCH_SR`, `EYE_POINT_RAD`,
`METER_GAIN_MAX`, `eyePatchRad`, `fieldMagnification`) as re-exports or
one-line wrappers over the instrument; `ThreeUi` holds the active instrument
(`this.instrument`: `NAKED_EYE`, or the one an app sets while it runs
with `setInstrument`, null putting the eye back) and sends the shader
what it needs through
`absoluteUniforms` whenever it changes (`_setObserverUniforms`: `uEyePointRad`,
`uPoolRadiusDeg`, `uCoreShare`, and `uMaxStarSizePx`, the quad's largest
side held to the GPU's point-size range); `setStarMagnitudeOffset` sets
`uStarGain` from `instrumentStarGain`; the Sun's glare shader compiles the
eye's and a camera's functions (`NAKED_EYE.psf.glareGlsl`,
`CAMERA.psf.glareGlsl`) and picks the instrument's by `uGlareModel`
(`psf.glareModel`).  The user's observer, the eye or a camera (`CAMERA`:
the eye with a lens's veil round a disc, [Sun.md](Sun.md#glare); the
Settings' Observer row, `K` in `s=`), is `ThreeUi.observer`
(`setObserver`); an app's instrument overrides it while the app runs.  The field's magnification
(`instrumentMagnification`: a field narrower than 45° is a telescope's)
is the camera's, each frame, in the shader.  The field range holds the
camera's field: `setFov` (so `,` `.` `/`, a link's `fov=` and a flight's
field) clamps to `fieldRange()`, the active instrument's range on the
canvas while its limit is on (`setFieldLimit`, the Rubin app's "Rubin's
optics" switch), and setting the instrument, the limit or the canvas's
size re-applies it.  `RUBIN` copies the eye's light, PSF and adaptation
for now (a collecting area of 1), so everything that reads
`ui.instrument` reads the same numbers with it; its own PSF and the view
as it sees it are [#340](https://github.com/celestiary/web/issues/340)'s.

What is the eye's alone, and would change for another instrument: the
shaders carry the eye's PSF as a function (`eyePsf` in `stars.vert` and
`stars.frag`, a copy of `EYE_PSF_GLSL` a test keeps equal), so another
PSF (a telescope's diffraction and seeing, a lens's) would come in as
uniforms or a second function; the pool's radius and share are the rods';
the wing's floor (`STAR_WING_FLOOR`) is the eye's threshold for a feature
of 20-60′; the dark gain and the limit are the dark-adapted eye's; and
the telescope field's patch/M stands for an eyepiece whose exit pupil
fills the pupil.  A camera would also want a response of its own in
place of the eye's calibration (#208).

### The view as the instrument sees it

A proposal, not built ([#356](https://github.com/celestiary/web/issues/356),
split from [#340](https://github.com/celestiary/web/issues/340); the
maintainer's ask on [#334](https://github.com/celestiary/web/issues/334)):
the frame carried to the eye as an instrument would record it, and a
switch between that and the scene as drawn, so that a telescope pointed at
a body we have spacecraft photographs of (Rubin on Saturn, against
Cassini's) can be compared with them at the instrument's resolution.  The
stars and the far point already do this point by point (a point's light
pooled and drawn by the PSF); a resolved disc needs it for the whole
frame.

- **What it does.**  Two steps over the scene buffer: convolve with the
  instrument's PSF at its angular size on the screen (a Gaussian, or a
  Moffat for seeing, `resolutionArcsec` FWHM; a sum of two for a wing),
  then sample onto the detector's grid, `pixelScaleArcsec` on the sky,
  each detector pixel the mean of the screen pixels it covers (a box
  filter, so the light is kept), drawn back as blunt squares.  Both scale
  with the field: `side = pixelScaleArcsec / 3600 / fov × h` screen pixels,
  the PixelMarker's law (Rubin.md, Rubin's pixel); at the pixel limit
  (`side` = 1) the grid is the screen's and only the blur shows, wider than
  that it's a blur under a pixel and does nothing visible.
- **Where it sits.**  On `_sceneRT`, in exposure units, after the scene
  and the Cesium composite and before the atmosphere pass (the air is
  between the instrument and the sky, so a ground telescope's air is in
  the light it records: the pass would go after the atmosphere's light for
  the sky's own glow, which needs the atmosphere pass split at its tone
  map), and before the one tone map, so the blur mixes light, not display
  values.  The overlays (labels, lines, the pixel marker) are after it and
  stay sharp.  The meter reads after it, as the instrument's frame.
- **The stars.**  Their sprites are already the eye's PSF; under the pass
  they would be the instrument's PSF instead (`uPoolRadiusDeg` and the
  core from the instrument) and the pass skips the point layer, or draws
  them as single-pixel deltas into it.  Which of those is cheaper is the
  first thing to measure.
- **Inputs**, all on the instrument record (`observer/instrument.js`):
  `pixelScaleArcsec`, `resolutionArcsec`, a PSF shape (new: `psf.kind`,
  Gaussian or Moffat β), and for a camera a response (#208).  None for the
  naked eye, which hides the switch.
- **The switch.**  A toggle in the app's panel ("As Rubin records it"),
  off by default, a field in the app's token (`seen=1`), and `?seen=1`
  for any instrument; the HDR fallback (`?hdr=0`) skips it.
- **Cost.**  A separable blur at a few taps a side over the frame and one
  box downsample: two half-float passes at most, run only with the switch
  on, behind a `perf.begin('instrument')` marker.
- **Checks.**  A star's summed light over its pixels the same with the
  pass on and off (the blur keeps light); a point's FWHM in screen pixels
  `resolutionArcsec / 3600 / fov × h`; Saturn from the Rubin seat at the
  pixel limit beside a Cassini frame scaled to Rubin's 0.2″, by eye.

### A star beside the Moon

The user's three views of HIP 46635 (V 8.4) on #198: 0.4389° over 877
px, 1.80″ a pixel; the Moon 0.536° across, 19.5% lit, 25° up from Bay
Village.  View 1 has the lit crescent's edge in the frame, view 2 only
the night side, view 3 a corner of the night side.  Measured on
SwiftShader at 1469×877, settled, Cesium's Moon before and after #203
(d7fbaf3, b207b89), and celestiary's own Moon; values in exposure units
through the air, before the tone map:

| View | Moon | Gain | Meter at keyed: mean / 2% | Lit (p50 / p90), display | Night (p50 / p90), display | Star: buffer → display |
|---|---|---|---|---|---|---|
| 1 | Cesium, before | 15.1 | 4.1e-8 / 0.034 | 0.56 / 1.00, 131 / 207 | 0.11 / 0.22, 18 / 47 | 1.6e-3 → 0 |
| 1 | Cesium, after | 15.1 | 4.1e-8 / 0.034 | 0.45 / 1.07, 103 / 205 | 3.0e-4 / 5.4e-4, 0 | 1.6e-3 → 0 |
| 1 | celestiary's | 15.1 | 4.1e-8 / 0.034 | 0.64 / 1.78, 155 / 220 | 0 | 1.6e-3 → 0 |
| 2 | Cesium, before | 30.5 | 3.6e-6 / 0.015 | | 0.23 / 0.45, 48 / 104 | 2.9e-3 → 0 |
| 2 | Cesium, after | 4,824 | 3.6e-7 / 4.0e-5 | | 0.10 / 0.17, 17 / 37 | 0.45 → 106 |
| 2 | celestiary's | 5.9e5 | 2.6e-8 / 2.6e-8 | | 0 | 7.8 → 234 |
| 3 | any | 5.9e5 | 2.6e-8 / 2.6e-8 | | before 4,330, after 3-7, celestiary's 0 | 7.8 → 234 |

- **View 2 was the night floor.**  Cesium's 2% of sunlight over the night
  side (#203 replaced it with earthshine) was 0.015 at the keyed
  exposure, and the 2% rule held the gain to 30 on it, where the star is
  3e-3.  With earthshine, 2e-5, the gain opens 160-fold, and the star
  shows at 106 of 255 over an earthlit side at 17-37.  The gain is 4,824,
  not the 1.5e4 the earthshine alone asks for: Jupiter, 0.02% of the
  frame, weighs 15% of the way to its own anchor (`sunlitBodyGain`).
- **View 1 is the design.**  The Moon is wider than the field, so it
  doesn't anchor (only a disc that fits does), and the lit edge, 3.4% of
  the frame, is the 2% the highlight rule keys on.  At that gain the star
  is 1/274 of the median lit pixel, and Neutral's toe (6.25·x² under
  0.08) shows 1.6e-3 as 1.7e-5, nothing.  At EV +5, +6 and +7 its peak is
  6, 17 and 43 of 255.
- **Not the cause**: no glare or halo is drawn round the Moon, and the
  sky by it reads 2.5e-8 at the keyed exposure, under the meter's floor;
  the eye's response (below) is the night sky's light only, never the
  stars'; the star's kernel (σ 0.75 px, 1.35″, a 3.2″ FWHM, its peak
  0.88 of the law) is a seeing disc's size; the air takes 20% of the
  star's light (0.25 mag), and the Moon's alike.
- **Against physics.**  The star's peak in a 1.8″ pixel under 2.5-3″ seeing
  is 10.8-11.1 mag/arcsec² (celestiary's kernel: 11.1).  The lit crescent
  is 5.9-6.0 mag/arcsec² on average at this phase (Horizons; 3.5-4 is a
  full Moon's), so the star's peak is 1/90-1/120 of a lit pixel.  The
  earthlit side is Earth's 6.9e-5 of sunlight times the full Moon's
  3.4 mag/arcsec², 13.8-14.4, so the star's peak is 12-28 times an
  earthlit pixel.  Rendered: 1/274 of the median lit pixel in view 1, and
  about 1/1,100 of the crescent's mean (celestiary's Moon is 3.25 stops
  bright, #192); 4.5 times the median earthlit pixel in view 2 (2.6 times
  its 90th percentile), so the earthshine is 3-6 times bright against the
  star, the same calibration.  The star over the sky: 3,700 rendered, about
  4,000 for a clear sky of 20.0 by the Moon.
- **A camera at view 1's exposure** would show it.  Celestiary's
  surfaces are lit in linear light (the Moon's map a linear stretch of I/F;
  [colour spaces](#colour-spaces)), and the star's value is linear
  light against them, so a ratio of 1/100 in light is 1/100 in the buffer,
  where a JPEG's sRGB curve makes it 0.10, 25 of 255; and Neutral's toe
  then squares it.  With the Moon at its physical brightness (the gain 9.5
  times higher) the star would be 0.016 in the buffer: 0.4 of 255 through
  Neutral, 33 through the sRGB curve.  The photographs (#192) also
  exposed past the Moon, its lit side saturated.

**Done: the Moon's photometry** (#192's first proposal; Planet.md, [the
Moon's photometry](Planet.md#the-moons-photometry)).  Both Moons are lit
by a lunar photometric function whose disc follows Horizons' V(1, α), with
the colour map's stored values, a linear stretch of I/F (so not decoded:
sRGB-decoded the highlands would be 4.5 times the maria, where the Moon's
are about 2), scaled to the Moon's normal albedo, and both have
earthshine through the same function.  Measured at the user's view on
#192 (`cq=0.3804,-0.6783,-0.151,0.6103;fov=0.7547deg`, at 1000×597, so
4.55″ a pixel), the linear buffer read through the atmosphere pass
(`uDebug` 7) and divided by its transmittance (`uDebug` 1), so airless,
as Horizons' numbers are; a pixel's value over the exposure is radiance in
three's units, whose ratio to the Sun's irradiance at 1 AU gives
magnitudes:

| | Moon, V | Lit part's mean, mag/″² | Earthlit side's median, mag/″² | Gain (ev=10) |
|---|---|---|---|---|
| Horizons (`lunarPhotometry.horizons.json`) | −8.42 | 5.97 | 13.8-14.4 (above) | |
| The model over the texture, this face | −8.32 | | | |
| Before, celestiary's Moon | −10.95 | 3.41 | black (20.4: the sky's own light) | 1 |
| After, celestiary's Moon | −8.31 | 6.07 | 13.72 | 2.09 |
| After, Cesium's Moon (same page, layer forced on) | −8.32 | 6.05 | 13.72 | 2.09 |

- **The Moon's light** is Horizons' to 0.11 mag, and the model's for the
  face shown to 0.01: Horizons' law is for a uniform Moon, and this waning
  crescent is the maria's side, 0.10 mag under it (the model over the
  texture puts the waxing crescent at the same phase 0.10 over it, the
  measured asymmetry of the lunar phase curve).  Before, it was 2.5 mag,
  3.4 stops, bright.  With Earth's air (24.9° up) it is −7.96.
- **Ratios in the linear buffer**, at ev=4 and sm=0 (no star bloom), against
  physics at the same pixel and kernel (σ 0.6 px, 2.7″, a seeing disc):
  HIP 46635's peak by the star law, 0.0066 (measured 0.0048, its centre
  off a pixel's), over the lit part's mean, 2.73: 1/414, against 1/439
  (5.97) to 1/481 (6.07); the lit mean over the earthlit median, 0.0024:
  1,146, against 1,350-2,350; the star's peak over the earthlit median: 2.8,
  against 3.1-5.4.  So the earthshine is at the bright end of its range
  (0.1-0.6 mag over it; it was 3-6 times bright on Cesium's Moon, and
  missing on celestiary's), and the star is within 0.1-0.2 mag of the lit
  side.  At #198's 1.8″ pixels the star's peak is 1/100 of a lit pixel, as
  above; the ratios scale with a pixel's area, as a camera's do.
- **On screen at ev=10** (sm=2, the user's link): the crescent is
  saturated (15% of the disc at 250 or more), the earthlit side shows its
  maria and craters at 20 of 255 (10-32), HIP 46635 at 175, Jupiter blown,
  the terminator's relief between: the photo's balance.  Before, the
  earthlit side was 0 and the star 148.  The meter's gain under the EV is
  2.09, from 1: the anchor now takes the Moon's own brightest surface at
  its phase (Planet.md, the meter), where Lambert's estimate held it at
  the target's keyed exposure.
- **Still the display**: Neutral's quadratic toe takes the earthlit side
  against the star, about 1:3 in light, to 20 against 175 on screen.  A
  camera response, for a telescope's field or as a switch, that
  composites in linear light and ends in a camera's curve rather than
  Neutral's toe, would show it as the photographs do; the eye's
  calibration of the star field (the limit star at 20 of 255) is the
  toe's, so that is a mode beside the eye's, not a change to it.

**Done: the inverse-square light** (#192's second proposal; Planet.md,
[the Sun's light](Planet.md#the-suns-light-the-inverse-square)).  The
Sun's light fell off as 1/d^1.01, so Jupiter's disc at this view was 8.4
times the crescent's surface brightness, where Horizons has 1.57, and the
meter's gain, keyed to Jupiter, held the Moon down.  With 1/d² it is 1.61
(Jupiter 5.53 mag/arcsec² against Horizons' 5.48, the crescent 6.05), and
at the same EV the crescent is 2.5 times brighter in the buffer than in
the table above.

## Metered exposure

The target-keyed exposure ([Planet.md](Planet.md#lighting-and-exposure))
shows a sunlit target at its albedo and is the anchor.  Landed, the body
the camera stands on keys it, whatever is targeted
(`ThreeUi._updateExposure`): the eye is where it stands.  From the Rubin
Observatory's seat with 2026 ED138 targeted, 47 au out ([rubin/Rubin.md](rubin/Rubin.md)),
the target's exposure was 2,200× Earth's, Earth's night ground keyed the
meter at a gain of 10, and the sky had no stars; a far target is an
unresolved point there, with no sunlit surface to show at its albedo.
Over it a **metered
gain** adapts to what's in the frame, as the eye or an auto-exposing camera
does (`exposure.js` `meteredGain`, `ThreeUi._meter`):

1. Every `METER_EVERY_FRAMES` (4) frames the atmosphere pass renders its
   linear composite, sky plus scene through the transmittance in exposure
   units before the tone map (its probe view 7, `composition.md`), into a
   32×32 float target, which is read back asynchronously, a frame or more
   late ([the meter's readback](#the-meters-readback)).
2. The frame's **mean log luminance**, divided by the gain it was rendered
   at so it is the scene's at the keyed exposure, asks for the gain that
   brings it to `METER_KEY` (0.3, middle grey for a white of 1.5).  Pixels
   under `METER_FLOOR` (2.7e-7) count as the floor, so black asks for
   `METER_GAIN_MAX` = `METER_KEY / METER_FLOOR` = 1.13e6 (4e6 and 7.5e-8
   before the screen was encoded), not infinity.  That
   is the eye's dark adaptation: a scene of 2.8e-2 cd/m² (a moonlit
   landscape) shown as a sunlit one, set so that magnitude 6.5 just shows
   (above).  **The dark end is absolute**, over Earth's keyed exposure:
   the keyed exposure scales with the Sun's irradiance at the target
   (0.15× Earth's at Mercury, 1,560× at Pluto's 39.5 AU, by the inverse
   square; 0.4× and 40× under the old 1/d^1.01 falloff, when this rule
   was written: [Planet.md, the Sun's light](Planet.md#the-suns-light-the-inverse-square)),
   and a floor and ceiling in
   keyed units made a dark frame's exposure, and the stars' limit with it,
   depend on the target, a magnitude shallower at Mercury and four deeper
   at Pluto (the user's preview: Mercury few stars, Pluto nearly all).
   So the floor is `METER_FLOOR × keyedOverEarth` and the ceiling
   `METER_GAIN_MAX / keyedOverEarth` in keyed units (`meteredGain`), and
   a dark frame reaches the same exposure, and the same limit, from
   Mercury to Pluto; the sunlit end (never below 1, the highlight cap)
   stays keyed, so a sunlit target shows at its albedo.
3. **Never below 1 for a sunlit scene.**  The luminance the brightest
   `METER_HIGHLIGHT_FRACTION` (2%) of the frame exceeds is lifted to at
   most `METER_HIGHLIGHT` (0.6, a sunlit surface of albedo 0.4): a frame
   holding a sunlit surface (the Moon at quarter, Mars from orbit, Earth's
   clouds, a midday sky) keeps the keyed exposure; a low Sun's sky and
   ground, a twilight, are lifted toward the key; a star field, whose
   sprites cover less than 2% of the frame, runs to the dark-adapted gain.
4. **Below 1 only for a blown highlight.**  Where a twentieth of the
   frame (`METER_BLOWN_FRACTION`, 0.05) is over `METER_BLOWN_VALUE` (20
   sunlit whites: only a self-luminous surface is, the Sun's disc at
   46,000; the sky round a low Sun peaks at a few whites over 2% of the
   frame, a sunlit surface is never over 1.5), the gain falls to bring
   that twentieth to `METER_HIGHLIGHT` (0.6, a sunlit surface), to
   `METER_GAIN_MIN` (5e-6) at most: the Sun's disc, from within 12 radii
   or a 2° field from 1 AU, shows its granulation and limb.  A quarter of
   the frame over a white (the first cut) missed the user's view from 2.5
   radii, where the disc was 22% of the frame and stayed a white at gain
   1 (`meterLast`: highlight 46,810, `blown` at the floor).  Brought to a white
   (the first cut) it was a flat light grey: the tone map's shoulder
   compressed the texture's 0.5-1 into 0.78-0.95 of the display (the
   user's preview, 0xEE), and its limb glow, a display-valued shell,
   stayed white round it; the glow now carries the disc's radiance
   (`newAtmosphere`), and a lift of the disc's colour with the camera's
   distance, white past 0.2 AU, is gone, so the disc keeps its
   granulation wherever it fills the twentieth.  Smaller in the frame,
   rule 6 brings the gain to its surface once its disc is resolved
   (from 8 to 32 px across), and under that it is a point in whatever
   the rest of the frame asks.
5. **A sunlit body in the frame anchors the gain, continuously in its
   share of the field** (`sunlitBodyGain`, from `ThreeUi._sunlitBodies`:
   every planet and moon whose disc is in the frame, with its lit
   fraction from its phase, its diameter in pixels and its share of the
   frame's pixels).  The anchor is the gain at which the body's brightest
   sunlit surface is at a target value: its sunlit white at the
   target-keyed exposure (`DISPLAY_GAIN × keyed(target) / keyed(body)`)
   times `HIGHLIGHT_ALBEDO_FACTOR` (2.5) × its Bond albedo, to 1 (Earth's
   clouds are 0.9 over its 0.37, the Moon's highlands 0.2 over its 0.12).
   Two blends, both in log gain and both over the disc's share of the
   frame's pixels (its solid angle over the field's), so a step of zoom
   never steps the exposure:
   - **how much of the anchor applies, by the disc's share of the frame**
     (`SUNLIT_FRAME_WEIGHT`, 0.01% to 0.2%): adaptation follows the
     luminance integrated over the field, so a bright source weighs by
     its solid angle, not by its size in pixels.  None for a speck of the
     field: the full Moon at 45° is a 0.5° disc in 45° × 72°, 0.006%, and
     barely moves a dark-adapted eye in space, so it leaves the gain to
     the frame and is a dazzling white disc among the stars; Jupiter from
     Earth at 45° (40″) a star of the night.  All of it by 0.2%, where
     the target's own blend (next) begins, so the two blends chain, and
     well under the 2% at which the highlight rule takes the disc itself,
     so the rules agree over the user's telescope steps (1.8-2.3%) and
     Jupiter at a 0.1° field (0.4-0.6%) keeps its bands.  The second cut
     weighed the anchor by the disc's diameter in pixels (1.5 to 6 px), a
     resolution, not a luminance: the Moon's 4 px disc on the 300 px test
     viewport took a star field from 4e6 to 40 and showed none of its 975
     stars, and on a 1080 px screen (7 px) every field with the Moon in it
     went to 3.3 ([#157](https://github.com/celestiary/web/issues/157)'s
     PR).
   - **the target, by the disc's share of the frame**
     (`SUNLIT_FRAME_FRACTION`, 0.2% to 2%): a white
     (`METER_HIGHLIGHT_MAX`) for a small disc, falling to a sunlit
     surface (`METER_HIGHLIGHT`, 0.6) as the share reaches the 2% the
     highlight rule above keys on, so the two rules agree where they
     meet and the disc is exposed alike whichever holds.  A ±15% step of
     zoom moves the gain under 20% over the anchored disc, and under
     three stops where the anchor weighs in.

   What a bright small disc does take from the stars, physically, is
   not the eye's gain: its **veiling glare** (Stiles-Holladay, `L_veil ≈
   10·E/θ²` cd/m² for an illuminance E in lux at θ degrees from the
   source: the full Moon's 0.25 lux veils 0.1 cd/m² at 5° and 0.006 at
   20°, 50× and 3× a dark sky) is light in the field, which the meter
   would read and which hides the stars near the disc; and from Earth's
   surface the **moonlit sky** (0.001-0.003 cd/m² near full, 2-3
   magnitudes over a dark site) hides the faint stars everywhere.
   The Suntan craft (suntan/Suntan.md) are sunlit bodies too, handed in
   by the scene (`Scene.sunlitCraft`), not in its objects, and a targeted
   craft keys the exposure (`Scene.targetCraftNode`), where its target
   object, the Sun, keys nothing.

   The Sun's glare is drawn now, by the CIE's disability glare equation
   and metered like any light ([Sun.md, glare](Sun.md#glare); it replaced
   the Sun's glow shell); the Moon's, Venus's and Jupiter's are the next
   step for the anchor, by the same function, the moonlit sky belongs to the atmosphere
   pass (a second, weak source), and until then a wide field with the
   Moon in it shows every star a dark site does, with the Moon white.

   The Moon filling a 1° field: 1.33, its highlands at 0.6 and its
   maria dimmer (the hard cap's 3.3, a white, is what `starsDebug`
   logs); in a 10° field, 0.13% of it, most of the way into the weight,
   the gain is within a few times the anchor (7.4 here) and the
   Moon a bright disc, its highlands over white, the brightest stars
   left; at 45° the field keeps 4e6 and its stars; Earth's crescent from
   94,000 km (1.3% of the frame): 1.1, its clouds just white, no stars; Jupiter at a
   telescope's 0.04° field from Earth, 275 px across on a 1140 px frame
   (2.3% of it): 2.16 (its keyed exposure was 5.3× Earth's by
   `exposureAt` under the old falloff, 28× by the inverse square; the gain
   is over Jupiter's own keyed exposure either way), its brightest band at 0.6 and its centre at 0.43, and
   2.16 and 2.20 at the next two steps of zoom out (255 and 230 px, the
   last under 2%), where the first cut gave 2.16, 2.16 and 4e6.  The
   percentile rules
   above miss a body under 2% of the pixels, and ran a frame with Earth's
   crescent in it to the dark-adapted gain: the crescent a flat white (the
   user's preview).  An eye or a camera won't blow out the one lit thing in
   view, and with it in view the stars legitimately go; with no lit body
   in view the field keeps its dark adaptation.  The first cut
   (`sunlitBodyCap`, kept for `starsDebug`) was a hard cap that took a
   body as resolved by its angular size against the eye's 10′ patch,
   whatever the field of view: at the telescope field Jupiter, 300 px
   across but 40″, never anchored, the 2% rule alone held it at 0.6, and
   when a step of zoom took the disc under 2% of the frame the rule
   dropped it and the gain went to 4e6, the disc from its bands to a
   flat white at once (the user's preview).  Only a disc that fits in the
   frame anchors (the lit fraction is the whole disc's: from the ground or
   low orbit on the night side the lit part is beyond the frame, and the
   dark ground adapts), and only with a twentieth of it lit
   (`LIT_FRACTION_MIN`): a limb crescent past 154° of phase doesn't put
   out the night side's cities from orbit.  Never under 1: the target's
   own sunlit side keeps its keyed exposure.
6. **A self-luminous disc in the frame brings the gain to its surface**
   (`luminousDiscGain`, from `ThreeUi._luminousDiscs`: the Sun's mesh
   when it is in the frame, with its diameter in pixels).  Once the disc
   is resolved the gain is blended, in log gain, from the meter's answer
   at 8 px of diameter to the disc's own at 32 px (`LUMINOUS_DISC_PX`,
   scaled by the pixel ratio): the gain at which the disc's radiance
   (`SUN_DISC_RADIANCE`, 69,357 at Earth's keyed exposure) shows as
   `METER_HIGHLIGHT`, with its granulation and limb.  So the Sun from
   5-52 AU is a point in a dark-adapted field; from 1 AU at 45° on a
   1080 px screen (13 px) the blend has begun; from within about 60 Gm
   (32 px) its disc shows its surface; and there is no jump between, as a
   camera pointed at the Sun stops down.  The stars go as the disc takes
   the frame.  The blown rule above needed a twentieth of the frame, which
   the disc reaches only from 5 Gm, and the user saw a white disc from
   50 Gm in.  The floor `METER_GAIN_MIN` is absolute, over Earth's keyed
   exposure, as the ceiling is: from Pluto's keyed exposure the same disc
   needs 1,560× less (37× under the old falloff).  The disc counts as much
   of it as the camera sees past the bodies in front (an eclipse: the
   visible part's equivalent disc, none under 1e-3 of it: [Sun.md,
   eclipses](Sun.md#eclipses)), so in totality the meter exposes for the
   corona and the darkened sky.
7. **While the scene loads**, a frame with nothing in it (every sample
   exactly zero: a texture or the star catalogue still to come) asks for
   nothing, and the gain stays (`frameCanBeEmpty`: the star catalogue not
   yet drawn, or the exposure target's surface not ready and no Cesium
   layer standing in).  Without this the gain ran to 3e6 on the black
   loading frame and the planet, when it came, overflowed the buffer.
   Once loaded, a black frame is a dark one and runs to the dark-adapted
   gain: the pixels can't tell the two apart.  The first cut decided it
   from them (empty if the meter's maximum was exactly zero), and that
   missed the user's star field on an M2 Mac with nothing in the console:
   the meter is 1,024 single taps over the frame, under 1% of its pixels,
   and a star field at the keyed exposure is a few hundred 2 px points of
   1e-5 to 1e-7 (Sirius 4e-5), so every tap can miss them, and under
   half-float's smallest normal value (6.1e-5) a GPU may flush them to
   zero outright (the 4 px sprites before the round kernel put Sirius's
   centre at 8e-5, which survived); the frame read zero, the gain held at
   1, and the stars stayed 1e-5 of white.  On SwiftShader, which keeps
   half-float denormals, the meter's brightest tap at 1080p was one star's
   edge at 4e-8.  Since [pre-exposure](#pre-exposure) the floor is
   explicit (`emitted`): a star field at gain 1 writes nothing to the
   buffer on any GPU, so the rule stays for as long as the loading frame
   renders at gain 1, and the scene, not the pixels, says whether the
   frame can be empty.  The LDR fallback's bytes quantize a star field to zero,
   so it takes every black frame as dark, and a planet loading there is
   blown out for the second the gain takes to fall.  `c.ui.starsDebug()`
   logs the meter's last reading, the gain and its cap with the bodies
   that set it, the GPU's point-size range and fragment precision and a
   few stars' sprites, for checking a build on a machine at hand.
8. **The meter sees only the physical scene.**  Labels, orbit paths,
   asterism and expansion lines, grids and the pick marker are drawn in
   the overlay pass, after the readback (`shared.js` `overlay` puts every
   node of one on `OVERLAY_LAYER`).  In the scene pass, through
   `sceneReferred`, their values were fixed display values, so their
   keyed reading fell as the gain rose and the highlight rule found a
   fixed point wherever the gain was when their pixels reached the
   frame's 2%: the user's star field with labels and orbits on settled
   at 1,700-1e4 instead of 4e6 and lost its faint stars.  With them out,
   a frame meters the same with every overlay on as off.  What still
   reaches the buffer display-valued is a body's far point (a few pixels,
   kept in the scene pass so the day sky hides it as it does the stars;
   DESIGN.md; past 2^22 radii from the camera it is the only picture of a
   body, never handed over to a mesh whatever the field, DESIGN.md [the far
   point](../../DESIGN.md#the-far-point)).  The rings are lit in exposure units (rings.md,
   "Lighting"), so the meter reads them as it does the globe.
9. The gain **eases in log space** (`easeExposure`), with a time constant
   of `METER_TAU_UP_SECONDS` (0.75 s) rising, the eye adapting to the dark,
   and `METER_TAU_DOWN_SECONDS` (0.15 s) falling, a camera catching up with a
   planet come upon from a star field; the rendered exposure eases toward
   the meter's and the keyed exposure with `EXPOSURE_TAU_SECONDS` (0.25 s,
   between targets too).  **These are the observer's, not the scene's**:
   the instrument's `adaptation` (`observer/instrument.js` `ADAPTATION`,
   [the instrument](#the-instrument)), which `ThreeUi._updateExposure`
   reads from `this.instrument`, so another instrument (#236's binoculars,
   a camera) brings its own; `exposure.js` keeps the three names as the
   naked eye's values.  They were 1.5 s, 0.3 s and 0.5 s; the maintainer
   halved them: more like the eye's first seconds, but slow to get one's
   bearings by in the first scene (from the Sun's stopped-down disc to the
   dark-adapted field, 17 stops, the gain was within a stop of its goal in
   4.25 s, and is now in 2.1 s, `instrument.test.js`).  The real eye's dark
   adaptation takes minutes; these are a camera's.  The measurements quoted
   elsewhere in this doc were taken with the old constants.  The gain asked for is the scene's whatever
   exposure the frame was rendered at (step 2), so there is no loop to
   oscillate: at a fixed view the goal is a constant and the gain settles
   on it; as the view moves the goal moves with the frame's content and
   the easing smooths it.
10. **The galaxy from outside anchors the gain** (`galaxyGain`;
   [MilkyWay.md, "Exposure"](MilkyWay.md#exposure-framed-as-a-photograph-from-outside)),
   as a camera framing a galaxy exposes for the galaxy.  The rules above
   key the frame's mean, which the black round it floors, and stop at the
   dark-adapted 4e6, where a disc of 21-24 mag/arcsec² is 0.01-0.1: faint
   arms round a small bar, which the user had to lift by hand.  Instead the
   brightest 2% of the frame's lit part (`meanLogLuminance`: the pixels
   within 1e-3 of its 2% highlight) is brought to `GALAXY_HIGHLIGHT` (1.5,
   at the shoulder).  This is blended in log gain by how far outside the
   galaxy the camera is (`galaxyModel.js` `outsideWeight`, 0 anywhere in
   the disc, so the night sky and its stars keep the eye's gain), and by
   the lit part's share of the frame (0.5% to 5%).  It may pass
   `METER_GAIN_MAX`, as a long exposure does, to `GALAXY_GAIN_MAX` (1e10);
   the stars' limit deepens with it, and from outside the catalogue's stars
   are fainter than magnitude 11.  Face-on from 45 or 100 kpc the gain
   settles at 1.2e8, oblique from 50 kpc at 8.3e7, edge-on from 80 kpc at
   5.2e7; from 3 kpc over the Sun it stays at 4e6.

The exposure then reaches everything in the buffer's units: the surfaces
(the scene pass), the sky (`uSkyExposure`), the stars (`exposureRelative`),
and Cesium's frames, whose decode is scaled by the exposure over the body's
keyed one (`ThreeUi.exposureOf`) so the two sides of the swap move together.
In the LDR fallback the meter reads the 8-bit composite, display values: in
the dark, where the gain matters, Neutral's toe is near linear and the gain
is close; in the bright it is under-read and the gain stays at 1.

The overflow in step 5 is guarded everywhere: the scene pass's exposure
multiply, the decode, the stars and the Sun's disc clamp to `HDR_MAX_VALUE`
(6e4, under half-float's 65504), since a value past it becomes Inf, NaN out
of the tone map, a black pixel, and a meter that reads black holds the gain
that overflowed it; a non-finite pixel in the meter counts as the maximum.
The other end is floored: emitted radiance under `HDR_MIN_NORMAL` (6.1e-5,
half-float's smallest normal value) is written as zero (below).

### Travel

**On the way to a body, the exposure follows the destination**
(`ThreeUi.approach`, `exposure.js arrivalGain` and `approachExposure`;
DESIGN.md, [approach](../../DESIGN.md#approach)).  The meter alone can't:
the destination is a few pixels across until the last few frames of a
1.8 s travel, and the gain eases up with a time constant of 0.75 s (rule 9,
the eye adapting to the dark; 1.5 s when this was written).  So a body arrived at whatever exposure
the meter had been heading for, and took seconds to settle:

- from the Sun's view, just after loading (the meter stopped down for the
  disc, 0.01 of the keyed exposure), Mars arrived at 0.5 of its gain with
  its disc at 0.3% of its settled brightness, 3 s to settle (the user's
  report: "mars is dark as i approach");
- from a dark-adapted frame, Earth arrived at a gain of 4,300 and the Moon
  4,900, white, 2-3 s to settle; Jupiter and Europa at 5 and 12;
- and with the colour map still loading, the surface wasn't drawn, the
  meter held (rule 7) at the Sun's gain, and Mars was missing until the
  map came, then dark for seconds more.

When the travel starts, the gain the meter will settle on at the arrival
is worked out from the arrival pose: the sunlit-disc anchor (rule 5) of
the body and of whatever else is in that frame, over a frame otherwise
dark (the dark-adapted gain, absolute).  A sunlit arrival is exposed for
its disc (Mars 1.07, Jupiter, Earth and Europa 1); a night-side one,
which doesn't anchor, for the dark.  Each frame of the travel renders at
the exposure it would have had blended to the arrival's, evenly in stops,
by the position channel's eased progress, so it is the old exposure while
the camera turns and the arrival's when it gets there.  On arriving the
meter is handed that gain as its gain and its goal, and readings of
frames drawn on the way don't set the goal (`_meterContext().approach`),
so nothing moves after.  The Moon is the exception that shows the rule's
limit: from beyond it, with Earth beside it in the frame, the frame's own
highlight rule (rule 3) takes the gain on from 2.6 to 1.35 in about half
a second (tau 0.3 s), as the prediction counts the discs' anchors and not
the frame's percentiles.  Measured, before and after, in the PR
([#220](https://github.com/celestiary/web/pull/220)).

**A flight from the homepage adapts as a quick camera does**
(`js/scene/flightExposure.js`; `Celestiary._flyTo`).  From the homepage the
camera starts at the Sun's stopped-down disc, and the blend above ran from
that exposure to Earth's sunlit disc's through the whole flight, both
twenty stops or more too dark for a star: the space crossed was black (the
user's report: "a new user doesn't know that there might be stars to
see").  Measured headless on the Earth card's flight, the limiting
magnitude at 40% of the way was −16.  A flight (a homepage card, a
homepage search result) instead:

- lets the meter go on reading, with a camera's adaptation
  (`FLIGHT_ADAPTATION`: 0.12 s up, 0.05 s down, 0.08 s for the exposure)
  in place of the eye's 0.75, 0.15 and 0.25 s, and holds the sky's
  exposure at the most it reached, so the destination's own light, as its
  disc grows, doesn't stop it down;
- lets the destination's exposure in as a cap on the sky's, five stops
  over the arrival's per halving of the disc's size on arriving
  (`flightSpanStops`): Earth from the Sun is some 20 stops under the sky,
  so the cap comes in with its disc at 6% of its arriving size, is at 16.6
  stops at 10%, 10 at a quarter, 5 at half and none on arriving.  So Earth
  first shows overexposed, with the brightest stars still out round it
  (the maintainer's ask: "some clue that you're seeing earth's
  surface/clouds while you're still seeing stars");
- compresses the highlights before the tone map while the frame is over
  the arrival's exposure (`compressHighlights`, `uFlightCompress` in the
  atmosphere pass, full from 3 stops over and none at the arrival's): over
  a knee of 0.25 the brightest channel goes logarithmically, a fifth of a
  knee per stop, so the 19 stops up to a cloud at the sky's exposure fit
  under PBR Neutral's white and a cloud stands 0.2 over the sea however
  overexposed.  Without it the disc was white until a few stops over;
- drops a reading of a frame drawn on the flight that lands after it (a
  frame of space read after arriving set the goal to the dark, and Earth
  went white).

Measured headless on the Earth card's flight (640×400, `?cesium=page`,
its clock held to 25 ms a frame so SwiftShader drew each stage): at 15.6
stops over, Earth 34 px across with its clouds' pattern and stars to
magnitude 3.1 round it; at 12, the stars gone but for a few (limit 0.3), the bands
clear; at 4, the disc 145 px across, seas and cloud bands as on arriving, lighter.
The first cap, 2.5 stops a halving, had the stars gone (limit −4) before
the disc was 15% of its arriving size.

`?flightExposure=` chooses the mode: `fast` (the default: the star field at
the dark-adapted eye's exposure, limiting magnitude 5.3 mid-flight at
640×400, until the destination's cap), `over` (`FLIGHT_OVER_STOPS`, 3 stops over that where the frame is
dark, fading out between 6 and 12 stops under the dark ceiling and as the
arrival comes in: 6.6, the Milky Way's glow showing), and `eye` (as a go,
the blend by progress with the meter held, as before).  A go (`g`, a
click) is unchanged.

### Pre-exposure

[#157](https://github.com/celestiary/web/issues/157).  **The buffer holds
the frame as exposed, every source alike.**  The scene pass multiplies a
lit surface by `toneMappingExposure`, which `_updateExposure` sets to the
target-keyed exposure times the metered gain (eased); `uExposureRelative`
is that same exposure over Earth's keyed one, `keyedOverEarth × gain`,
and every emitted source (the stars, the Milky Way, the Sun's disc and
its glow) multiplies its radiance at Earth's keyed exposure by it before
writing (`absoluteUniforms`); the sky's `uSkyExposure` and Cesium's
decode (`exposureOf`) carry the same exposure.  So a mag 6 star at the
dark gain is 0.054 in the buffer, Alnilam 2.8 (its kernel's peak 1.2 on
the 300 px viewport, 7.2 at 1080p), Sirius 52 (0.17, 9.4 and 170 at the
4e6 of before the encoding), the Milky Way's band
0.01-0.07, and the Sun's disc at the luminous-disc gain 0.600.
`ThreeUi._renderedGain` records the gain the frame renders with, once,
before the scene pass, and `_meter` divides its readback by that record:
not by the meter's goal, nor by `_meterGain`, which the exposure's own
0.5 s easing trails (`starsDebug` logs it as `renderedGain`).  The issue
took the buffer for the keyed scene with the gain applied after it, 1e-6
to 1e5; PR B had put the gain in the buffer already, and this is the
measurement.

**The floor.**  What falls under half-float's smallest normal value
(`HDR_MIN_NORMAL`, 6.1e-5) at the dark gain is invisible: a star fainter
than magnitude 13.4 (the limit star is 0.034, 2.5× less per magnitude), the
Gaussian halo past where the quad's window has taken it under a screen
step, and the Milky Way's outer disc from outside at a low gain (it
was the filtered edges of the point cloud's sprites, before #99).
SwiftShader keeps such values as subnormals; a GPU that flushes them
(ANGLE on Metal) stores zero.  `emitted()` (`hdr.js`, its GLSL in the
Milky Way's, the Sun's disc's and the glow's shaders, and a copy in
`stars.frag`, which is a file; a test keeps the constants equal) writes a
channel under the floor as zero, so every GPU holds the same buffer and a probe here reads
what the user's Mac holds.  It costs nothing visible: through the tone map
and the screen's encoding 6.1e-5 is 8e-5 of a screen step for a grey, and
a fifth of one at most for a saturated colour (whose weakest channel alone
the toe takes), and the star counts and pixels below were unchanged.  The Milky Way and the glow output premultiplied with
alpha 1 (their additive blend adds the colour as is), so the floor applies
to what reaches the buffer.  The Milky Way's march holds its light in a
half-float target unexposed, times 1e8 (`STORE_SCALE`), where it is 1e-3
to 10, and the pass applies the exposure and the floor after it.  The LDR fallback can't hold under 1/255 and
is unchanged to the pixel.

**At the keyed exposure** (gain 1: the loading frame, or a frame a sunlit
body anchors) the star field as a whole is under the floor: Sirius alone
peaks over it on a screen (1.2e-4), far under a screen step, nothing on
the test viewport.  That is why rule 7's `frameCanBeEmpty` stays: on any
GPU the meter can't tell a loading frame from a star field at gain 1 by
its pixels, and the scene has to say.  The star field is invisible there
either way (Sirius 4.4e-5 of white).

**The top of half-float** is reached by one source, the Sun's disc, and
only in a frame whose gain the disc doesn't set: a dark-adapted field with
the Sun a point or a small disc in it.  From 300 Gm at 4e6 the disc's
mesh, under a pixel, is 69,357 × 4e6 = 3e11 before the shoulder; the
buffer reads 5e4 in red, the shoulder's ceiling, with the glow's 1e4 on
top.  That is physical, 1e9 over white, and no buffer holds it: the
shoulder is the fix there, not a stopgap.  Once the disc is resolved the
luminous-disc gain brings it to 0.6 (rule 6), and nothing else is within
a decade of the ceiling: at 8 and 2 Gm the buffer's largest value is the
disc's glow, 60.

**Not the Alnilam dropout.**  Alnilam's buffer value at the dark gain is
1.3 to 9.4, far from either end, and it renders here at every view it is
in (106 to 171 of 255 at its exact pixel, 480×300).  A flush of
subnormals can't take it.  `c.ui.starProbe('Alnilam')` on the user's
Mac, at the view where it is missing, is still the measurement to make.

**Measured** (SwiftShader, 480×300, Cesium's layers off, `main` at
50bfcf8 against this change, each view settled; the scene buffer read as
half floats, each pixel's brightest channel classified against 6.1e-5
and 65,504; the meter's composite, which adds the sky, read as floats):

| View | Absolute gain | Stars ≥ 10 of 255 to 6.5 (to 6.0) / in view, before → after | Scene buffer: pixels > 0, before → after | Subnormal pixels in it, before → after | Smallest value after | At gain 1: subnormal, before → after |
|---|---|---|---|---|---|---|
| Earth from 65 Mm, the Moon's 4 px disc in the frame (`sunlitBodyGain` holds it at 40) | 40 | 0 (0) / 975 → the same | 5,767 → 19 | 5,748 → 0 | 7.7e-5 | 617 → 0 |
| Pluto from 12 Mm, 60° up and away from the Sun | 4.0e6 | 790 (490) / 844 → 793 (490) | 7,042 → 6,924 | 122 → 0 | 6.13e-5 | 6,108 → 0 |
| Orion from 232 Gm, the Milky Way on (the user's Alnilam permalink, `s=lpo`) | 4.0e6 | 1,227 (775) / 1,309 → the same | 19,906 → 19,298 | 258 → 0 | 6.13e-5 | 868 → 0 |
| The Sun from 300 Gm, bare | 3.97e6 | 1,300 (810) / 1,418 → the same | 11,180 → 10,898 | 283 → 0 | 6.12e-5 | 948 → 0 |

The buffer's largest value is the Sun's, 59,968, in the two views that
hold it, and no pixel is non-finite in any.  Every named star reads the
same before and after (Alnilam 106.6 of 255 at its exact pixel in the
Orion view, 159-171 in the Sun views; Sirius 96.7 / 194; a mag 6 star
32-55 at its brightest neighbour), the gains agree within the easing's
noise (under 1%), and the pixels lost are the ones under the floor.  The
Sun series at 71, 8 and 2 Gm and Jupiter at the telescope field from
0.04° to 0.3° read as PR B's tables have them (the gains 3.97e6, 8.65e-6,
8.65e-6; 2.16, 2.48, 4.37, 5.40; the disc at 0.600 and Jupiter's centre
at 0.43-1.07), before and after alike; a single pixel of the Sun's disc
varies run to run on `main` as here, since its granulation's clock is
the wall-clock start.  The meter's composite (`uDebug` 7, floats) still
holds values under 6.1e-5 after the floor: the sky's in-scatter where
the pass runs (Pluto's thin atmosphere with the Sun 8° up, 6,400
pixels), and its resampling of the buffer's pixels next to black (the
Sun views, 7,000); the half-float buffer, read directly, holds none.
`yarn parity`: 17 views, 87 checks, 0 failed, no baseline moved.

### The meter's readback

[#189](https://github.com/celestiary/web/issues/189).  The meter read its
32×32 target with a synchronous `readPixels`, which waits for everything
queued ahead of it: on the user's M2 (Chrome, ANGLE Metal) 8-11 ms a frame
on average, about 40 ms in the frame it ran, and 0.5 ms with the GPU already
drained (the overlay's sync mode), so all but half a millisecond was the
pipeline stall.  It alone set the 5th-percentile frame rate of 10-15.

**Now it waits for nothing** (`meterReadback.js` `AsyncReadback`,
`ThreeUi._meter`):

- The metering frame's `readPixels` goes into a pixel-pack buffer (an
  offset, not client memory), which queues a copy on the GPU and returns,
  and a fence (`fenceSync`) goes in after it.
- Every frame polls the fences in issue order with `getSyncParameter`,
  which doesn't wait.  WebGL updates a fence's status between tasks, so the
  soonest a read can be ready is the next frame.  The newest signalled
  read is copied out (`getBufferSubData`), and the older signalled reads
  too, into the same array, the newest last, so each buffer is free again.
- **Chrome's shadow copies.**  For a buffer with a `READ` usage
  (`STREAM_READ`), Chrome's GPU client gives each fence a shadow copy of
  every such buffer written since the fence before, and warns when a buffer
  it fences still has its last ("READ-usage buffer was written, then fenced,
  but written again before being read back. This discarded the shadow copy
  that was created to accelerate readback").  WebGL's `getBufferSubData`
  doesn't use the shadow (it is `GetBufferSubDataCHROMIUM`, a plain copy) and
  doesn't free it; only `bufferData` does (`GetOrCreateBuffer`).  Source:
  Chromium's `gles2_implementation.cc` (`AllocateShadowCopiesForReadback`,
  `GetBufferSubDataCHROMIUM`) and `readback_buffer_shadow_tracker.cc`.  So
  each buffer's storage is given again (`bufferData`) right before each of
  its reads, which frees the copy and leaves the fence nothing to discard.
  Before that, every read after a buffer's first warned, about 3 a second
  (one a metering), whether the reads were taken out or not: two earlier
  fixes (reading the older signalled reads out; allocating at the first
  read) assumed reading the buffer released its copy, and the test's
  stand-in context assumed it too.  `meterReadback.test.js`'s stand-in now
  keeps Chrome's rule.
- **A ring of three buffers** (`METER_RING_SIZE`), so a reading may be up to
  three meterings (12 frames) late without a metering waiting on the one
  before.  With every buffer in flight the metering is skipped, never
  waited for (`skipped` counts them).
- **What the frame was rendered with travels with its read**
  (`_meterContext`): the gain it rendered at (pre-exposure, above), the
  keyed exposure, the bodies and discs in view and the galaxy's weight.
  The reading divided by its own frame's gain is that frame's scene at the
  keyed exposure, so the gain asked for is the one the synchronous meter
  would have asked for from that frame, only later.  Divided by the gain
  at the reading's arrival instead, a reading three frames late in the
  0.3 s fall reads the scene brighter by however far the gain fell in
  those frames, and asks for too little (`meterReadback.test.js`).
- **The cadence stays every fourth frame** (`METER_EVERY_FRAMES`).  A frame
  or two of latency is under a quarter of the faster time constant (0.15 s,
  9 frames at 60 Hz; under a tenth of the 0.3 s it was); a metering every frame would quadruple the CPU of
  each (the sort of 1,024 pixels, the bodies in view, the 32×32 pass) for
  a curve that moves under 6% between meterings.
- **Which frames are sampled is said in one place**, `MeterCadence`
  (`meterReadback.js`): `_meter` advances it, and `ThreeUi.isMeterFrame`
  asks it, which is what Cesium's night lights draw by on frames they'd
  otherwise skip (CESIUM.md, "Night lights").
- **Synchronous where it must be**: without WebGL2's sync objects, in the
  LDR fallback (`?hdr=0`, whose bytes the path keeps as before), and with
  `?meter=sync`, for comparing the two on a machine at hand.

**The adaptation is the same curve, later.**  The gain asked for depends on
the frame's scene, not on the gain it was rendered at (step 2), so there is
no loop for the latency to destabilise: the goal's timeline is the
synchronous one shifted by the latency, and so is the eased gain's.  The
bun tests run the ring and the easing together over a lit scene, a step to
black and back to a twilight: at 1, 2 and 3 frames late the gain each frame
renders with is the synchronous curve that many frames earlier (to the
float32 buffer's rounding), it settles on the same gains (1, 4e6, 1,000),
and it never overshoots.

Measured in headless Chromium (SwiftShader, 320×200, Cesium's layers off,
frames on a 60 Hz clock with a browser frame between them), Earth from
20 Mm turned 180° away from it at frame 30 and back at frame 560, against
the same build with `?meter=sync`:

| | Synchronous | Asynchronous |
|---|---|---|
| Reads of the metering target (900 frames) | 225 `readPixels` into client memory | 192 into a pixel-pack buffer, none into client memory; 33 meterings skipped with the ring full |
| A reading's age when used | 0 | 5 frames by day, 15 with the night sky's march running (SwiftShader's GPU process falls behind the page) |
| Gain settled, looking away (frame 559) / back (899) | 1.094e5 / 1 | 1.084e5 (still easing, 8 frames behind) / 1 |
| Overshoot past the settled gain, either way | none | none |
| The curve against the synchronous one | | the same, 8-12 frames later |

The overlay (`?perf=1`, Earth's surface looking down, 480×300, a minute):
`main`'s `meter` row 757 ms of CPU a frame and 0.26 `readbacks`, SwiftShader's
stall; this change's 0.27 ms, no readbacks, 0.26 `pboReads` and 0.26
`getBufferSubData`; with `?meter=sync` 697 ms and 0.25 readbacks, as
`main`.  SwiftShader's latency is no measure of a GPU's: on one that keeps
up, a reading is a frame or two old.  `c.ui._meterLast.latency` (and
`starsDebug`) shows it on a machine at hand.


### User exposure compensation

[#192](https://github.com/celestiary/web/issues/192).  To match a photograph, whose exposure is the
photographer's, the frame takes a **user compensation in stops** (EV) over the metered exposure:
`evCompensation.js` `renderExposure(keyed, meterGain, ev)` is `keyed × meterGain × 2^ev`, the one
place the compensation meets the metered gain, and `_updateExposure` sets `toneMappingExposure`'s
goal from it (eased, as any exposure change is).  Everything that follows the exposure follows it:
lit surfaces, `uExposureRelative` (so the stars, the Milky Way and the Sun's disc, pre-exposed),
`uSkyExposure` and Cesium's decode (`exposureOf`), as a longer exposure on a camera brightens a
whole frame, a star field's limit magnitude included.

**The meter never sees it.**  `_renderedGain`, the gain the frame rendered with, is the eased
exposure over the keyed one, so it carries the compensation, and `_meter` divides its readback by
that record: the reading at the keyed exposure is the same at any compensation, the metered gain
is what it was, and there is no loop (a boosted frame doesn't ask for less).  The compensation is
not in `meteredGain` or the readback, so it merges with changes to either.

Set by `-` and `=` (a third of a stop a press, `[` and `]` being the stars' setting, `sm=`),
the link's `ev=` ([permalink.md](../permalink.md)) and the render panel's EV field (`` ` ``,
DESIGN.md [performance panel](../../DESIGN.md#performance-panel), with *Auto* for 0 and a
readout of the exposure, the keyed exposure and the metered gain and its goal); held to ±10 stops.  Measured
in SwiftShader on the Moon from Bay Village, the exposure's ratio across 3 presses was 2.00 (the
exposure is a pure multiplier), and the frame's mean luma went 2.5, 4.3, 6.3 at EV 0, +1, +2 and
1.1 at −2 (the display's toe and shoulder make the pixels follow less than linearly).

### Results

SwiftShader, 480×300, Cesium's layers off (celestiary's own bodies; the
swap is `yarn parity`'s, below), against `main` at the same commit.
Medians of the display luma (of 255) over a region; "gain" is the metered
gain the frame settled on, and "meter" what it read at the keyed exposure
(the mean log luminance, and the luminance the brightest 2% exceed).

| View | Gain | Meter (mean / 2%) | Region | Before | After |
|---|---|---|---|---|---|
| Earth's surface, outback, Sun 43° up | 1 | 0.67 / 1.9 | sky / ground | 90.8 / 191 | 90.8 / 191 |
| Earth's surface, Ganges plain, Sun 60° up | 1 | 0.76 / 2.1 | sky / ground | 98.5 / 191 | 98.6 / 191 |
| Earth from 400 km, Sun 14° up (`earth-low-dusk`) | 1 | 0.34 / 0.41 | all | 74.1 | 74.1 |
| Earth from 20,000 km, 64° phase | 1 | 1e-6 / 0.76 | disc / space | 58.3 / 0 | 55.9 / 0 |
| Earth from 20,000 km, at the terminator | 1.02 | 6e-7 / 0.59 | disc | mean 41.7 | mean 32.9 |
| Earth's night side from 20,000 km | 7.3e4 | 1e-10 / 8e-6 | disc median / 90th pct | 5.9 / 37 | 6.8 / 96 |
| Civil twilight, outback, Sun −4°, toward it | 4.4 | 0.017 / 0.13 | sky / glow / ground | 1 / 7.8 / 115 | 11.6 / 47.8 / 0 |
| Twilight from 3 km, Sun −5°, toward it | 7.2 | 0.002 / 0.08 | sky (lower half) | 10 | 55.6 |
| Nautical twilight, Sun −10°, toward it | 268 | 7e-5 / 1.8e-3 | sky / horizon | 0 / 0.2 | 0 / 55 |
| Nautical twilight, Sun −10°, away from it | 1,000 | 5e-5 / 5.7e-4 | sky 50° up / all | 0 / 0 | 0.9 / 1.9 |
| Night, Sun −35°, looking up | 4e6 | 6e-14 / 3e-9 | stars: pixels over 20 / 100 | 22,460 / 196 (display values) | 426 / 102 (242 stars over 10, to mag 6.5) |
| Deep space, 4.7 AU from the Sun, away from it | 4e6 (3.1e6 at 120 frames) | 6e-14 / 4e-9 | stars: pixels over 20 / 100 | 22,690 / 324 (display values) | 281 / 72 (410 stars over 10) |
| The Moon from 5,000 km, quarter | 1.22 | 2e-6 / 0.49 | lit disc | 61 | 77 |
| The daytime Moon, quarter, Sun 42° and Moon 38° up, 4.7° fov | 1 | 0.32 / 0.34 | sky / Moon | 72.4 / 127 | 72.4 / 127 |
| Mars, Valles Marineris, Sun 18° up, zenith (`mars-sky-zenith`) | 2.1 | 0.13 / 0.29 | zenith / 35° lower | 11 / 44 | 34 / 104 |
| Mars, same, away from the Sun (`mars-sky-antisolar`) | 1.9 | 0.16 / 0.19 | sky 50° up / horizon / ground | 19 / 36 / 34 | 47 / 77 / 76 |
| Mars, same, toward the Sun (`mars-sky-aureole`) | 1 | 0.53 / 2.3 | aureole / 40° off / ground | 210 / 92 / 48 | 210 / 92 / 52 |
| Mars from 232 m, Sun 26° up (`mars-low-horizon`) | 1.25 | 0.24 / 0.48 | ground / sky | 44 / 53 | 56 / 68 |
| Earth's crescent from 94,000 km, 30% lit, in a star field (`sunlitBodyCap`; with `sunlitBodyGain` the cap's target at 0.3% of the frame is 1.39, the gain 1.01, by the function) | 1.09 (the cap) | 7.5e-8 / 6.9e-8 | crescent (0.3% of the frame) | white, 4e6 (the second cut) | peak 238, median 100, none saturated; 7 stars |
| The Moon from the outback at night, 77% lit, 10° field (`sunlitBodyCap`) | 3.33 (the cap) | 2.3e-8 / 2.3e-8 | the disc | white, 4e6 (the second cut) | 47-232 with its phase |
| The Sun's disc, zooming in from 232 Gm to 8 Gm (`luminousDiscGain`; 1000×595, bare) | 4.0e6 at 4.5 px across (232 Gm), 1.8e6 at 10.5 px (100 Gm), 3,700 at 16 px (65 Gm), 1.67 at 21 px (50 Gm), 8.65e-6 from 35 px (30 Gm) | — | the disc | white to 5 Gm, then 0.6 | 6e4 to 50 Gm, 0.600 from 30 Gm; monotone, no jump |
| Jupiter from Earth at a telescope's field, zooming out, 0.04° to 0.3° (`sunlitBodyGain`; 1000×570, bare, the user's permalink) | 2.16 at 130 px across (2.3% of the frame), 2.16 at 121 px (2.0%), 2.20 at 109 px (1.6%), 2.58 at 87 px (1.0%), 4.57 at 52 px (0.37%), 5.37 at 17 px (0.04%) | — | the disc's centre, linear | 2.16, 2.16, then 4e6 (the hard cap, which never took Jupiter: 40″) | 0.43, 0.43, 0.44, 0.52, 0.93, 1.05: its bands at every step, a white only as a small disc; no step of gain over 14% between steps of 15-20% in zoom |
| The Sun's disc at 71 Gm, 8 Gm and 2 Gm, the clock set by the permalink (`noiseTime`, the shoulder, the glow's share) | 8.65e-6 at 8 and 2 Gm, 2.5e4 at 71 Gm | — | the disc, linear | NaN (black) at every distance; then 29 NaN on the rim at 71 Gm | 0.600 at the centre with the texture's colour at 8 and 2 Gm (limb 0.165); 49,980 at 71 Gm with the glow on its rim; no non-finite pixel in any frame |
| The Sun from 7 radii | 5e-6 (the floor: SwiftShader's disc is non-finite, which the meter counts as the maximum) | 66 / 1.2e10 | disc | black (SwiftShader; its rim 6e4) | the same |
| Earth star field from 65 Mm, 60° up and away from the Sun, the Moon's 3.5 px disc in the frame (0.006% of it) (`sunlitBodyGain` by the disc's share of the field, #157) | 4.0e6 (the pixel weight: 40) | 5e-14 / 1e-8 | stars ≥ 10 of 255 to 6.5 (to 6.0) / in view | 0 (0) / 975 at 40, the Moon's 4 px disc anchoring | 897 (528) / 975; the Moon a white disc |
| The Moon from 20,000 km over Earth's night side, 45° (0.008% of the frame) | 4.0e6 (was 133) | 5e-14 / 6e-9 | stars to 6.5 / in view | 0 / 986 | 910 / 986 |
| The Moon from the outback at night, 77% lit, 10° field (0.13% of the frame, `moon-night`) | 7.4 (was 3.33) | 1e-8 / 1e-8 | the disc | 47-232 with its phase | its highlands over white, the maria at 1.3; the brightest stars left (the limit −7.8) |
| Jupiter at 0.1° from Earth (52 px, 0.37% of the frame) | 4.37 (unchanged) | — | the disc's centre, linear | 0.90 | 0.90 |
| Jupiter at 0.3° (17 px, 0.04%) | 4,130 (was 5.4) | — | the disc's centre, linear | 1.05, just white | 815: a white point among the stars, the blow-out gradual over the zoom from 0.1° |

- **A sunlit scene is untouched**: the midday surface, Earth from orbit by
  day and at the terminator, the daytime Moon, Mars toward the Sun and
  from 400 km all read as before, at gain 1.  Earth's disc from 20,000 km
  is 4% darker in its median: the night lights' floor (the texture's grey
  land, 0.02-0.09, at a fixed display value) is gone from the dark limb.
- **The stars are gone from a sunlit frame** (space 0 instead of 6.8 mean
  beside Earth; the daytime sky): their light is under a sunlit surface's
  by 1e4 or more, so the keyed exposure can't show them, as a camera
  can't.  They are back where the frame is dark: at night and in deep
  space the gain reaches 4e6 (the 1.5 s constant then, 0.75 s now), and a 45° field holds
  240-410 stars over 10 of 255, to magnitude 6.5, the brightest first and
  blooming; the display-valued catalogue showed thousands at every
  exposure.
- **Mars's low Sun comes up**: 2.1× at the zenith (11 → 34, the lower sky
  44 → 104), 1.9× away from the Sun, 1.25× from 232 m; the view toward the
  Sun, whose top 2% is the aureole at 2.3, stays.  The sky's colour holds.
- **Twilight on Earth lifts 4× at −4°** (the sunset glow 7.8 → 48, the
  sky 1 → 12), 270-1,000× at −10°; the horizon band toward the Sun (1.8e-3
  of a white; away from it 5.7e-4, 8° up) caps the gain, so the stars,
  Sirius at 4.4e-5, reach threshold only once the sky is below ~1e-5,
  about −20°: later than the eye, which adapts to where it looks (the
  zenith at −10° is 1.2e-5), not the whole frame.  A centre-weighted meter
  is the follow-up.
- **The quarter Moon brightens 1.26×** (61 → 77): its top 2% is 0.49, under
  the 0.6 cap; from the dark-adapted night side of Earth it is white.
- **The night side from orbit** shows its cities at 7e4 gain (90th
  percentile 37 → 96): the night lights are a radiance now (3e-5 of a
  white for the texture's full white), invisible beside the day side at
  the terminator (as #93 will tune) and brought up with the frame.
- **The gain settles without pumping**: at a fixed view the goal is a
  constant and the gain approaches it monotonically (the star field: 57 →
  9.7e4 → 8.5e5 → 1.8e6 → 2.4e6 at 0, 1.9, 3.4, 4.8, 6.2 s); the last
  eight frames of every settled view agree to 1e-3.  A planet loading from
  a black frame keeps the gain (step 5).
- **The LDR fallback** (`?hdr=0`) meters its 8-bit composite: the star
  field reaches the dark-adapted gain and shows its stars; a planet that
  loads from black is blown out while the gain comes down through clipped
  readings, ×0.3 per metering, a few seconds.
- **The Sun up close** was taken as unjudgeable here: its disc's interior
  rendered non-finite on SwiftShader, black after the tone map, and the
  meter counted a non-finite pixel as the maximum, so the gain ran to
  its floor whatever the frame.  That was the noise's time going NaN for
  a permalink's past `t=` (above), on every GPU; with `noiseTime` the
  disc renders here (the rows above).  On a real
  GPU (the user's M2, 1.74 Gm, the disc 40% of the frame) the quarter
  reads 69,357 × the texture, about 59,000, the gain falls to 1.0e-5
  and the disc shows at 0.35-0.7 with its granulation and limb, the glow
  shell under it (`meteredGain`'s tests); brought to a white in the first
  cut it was a flat 0xEE.

## The eye and extended light

[#186](https://github.com/celestiary/web/issues/186), in
[#109](https://github.com/celestiary/web/issues/109).  Code: `eye.js` (the
model and the response), `nightSky.js` (the light), the atmosphere pass
(where they meet; [composition.md](atmos/composition.md#the-night-skys-own-light)).

### The problem

The star field is calibrated on a point: at the dark-adapted gain (then 4e6) a
star of magnitude 6.5, its light over the eye's 10′ patch, shows 0.12, just
visible ([physical stars](#physical-stars)).  The patch is then 20.3
mag/arcsec², 4.7 times a dark site's sky (22.0, 1.7e-4 cd/m²): that is the
eye's threshold contrast for a point, `POINT_THRESHOLD_CONTRAST`.  At the
same gain the dark sky is 0.026 in exposure units, the Milky Way's band
0.03-0.1 over it, and Neutral's toe, 6.25·x² under 0.08, shows them 1 and
2-15 of 255: black, and a band at the edge of seeing.  A real eye sees the
band at once, against a sky it sees as dark grey, not black.  Two things
make the difference, and the pipeline had neither: the eye adapts to the
night sky's own light (none of it was drawn: [below](#the-night-skys-own-light)),
and its rods pool light over large areas, so its threshold for a large field
is far lower than for a point.

That was before the screen was sRGB-encoded, at a dark gain of 4e6
([calibrated on the screen](#calibrated-on-the-screen)).  Since, the gain
is 1.13e6, the limit star 0.034 and the dark sky 0.0072 in exposure
units, and through the toe and the encoding the sky alone still shows 1 of
255 and the band 2-16: the contrasts are physical, and the screen values in
the toe what they were.

### The eye's threshold against field size

`eye.js` `thresholdContrast(diameter)`, over the dark site's sky:

- **Ricco's law** to `RICCO_DIAMETER_RAD` (0.5°): complete summation, the
  threshold's light fixed, so contrast × area is constant.  Dark-adapted
  rods sum completely over about half a degree near absolute threshold
  (Barlow 1958).  The eye's patch (9.7′) is inside it, which is why a
  point and its patch are one detection, and the curve is anchored there,
  on the star calibration: 4.7.
- **Piper's law** beyond: contrast × diameter (√area) constant, to the
  large field's threshold, which it reaches at 2.4° (`pipersEndRad`).
- **A large field**, `LARGE_FIELD_THRESHOLD_CONTRAST`, 0.1: Blackwell
  (1946)'s 121′ discs at this luminance reach a few hundredths at 50%
  detection in the laboratory; a soft-edged feature, seen without a forced
  choice, needs two or three times that (Crumey 2014's field factor).  The
  gegenschein and the zodiacal band, 10-30% over the sky, are at the naked
  eye's limit at the darkest sites, which agrees.

| Field | 10′ (the patch) | 30′ | 1° | 2.4° and up |
|---|---|---|---|---|
| Threshold contrast over a 22.0 sky | 4.7 | 0.49 | 0.24 | 0.1 |

So the rods are 47 times more sensitive, in surface brightness, to a large
field than to a point.  The display's viewer, light adapted on cones, pools
far less: on screen a feature a tenth over its surroundings, at the
stars' gain, is a twentieth of a screen step (through the tone map alone at
4e6, and through the encoding at 1.13e6).

### Where to apply it: three routes, and the one taken

1. **A low-pass, scale-dependent gain** (a pyramid of the frame, its coarse
   levels raised): it applies to whatever is large, which is the general
   answer.  But a bright star's light, blurred into the coarse levels and
   raised, becomes a halo degrees wide (Sirius at the dark gain, 170 over
   its patch, is 1.1 spread over 2°, ten times the band), so it needs the
   stars kept out of the low-pass, a median or a second buffer; it raises lit
   surfaces at night as well (a moonlit landscape is extended too), which
   is a wider change than this issue's; and it costs a pyramid a frame.
   Not taken; a follow-up if night landscapes need it.
2. **A separate response for the extended emitters**, in exposure units:
   the night sky's diffuse light (the galaxy, the zodiacal light, airglow)
   is known per source, and its features are degrees across, past Piper's
   range, where the threshold is the large field's.  So it is tone-mapped
   by a response of its own, which the eye model sets.  Taken: it is the
   simplest that is physically defensible, and it changes nothing else.
3. **Local adaptation** (each pixel's gain from its neighbourhood's
   luminance): the eye does adapt locally a little, but that compresses
   the band toward the sky rather than lifting it; it doesn't model
   summation, and the metered exposure already adapts the frame.  Not taken.

And one that doesn't work: drawing the night sky's light into the scene
buffer and letting the one tone map take it.  Under the toe a pedestal
raises what is on it: the dark sky (0.026) under the limit star took its
step on screen from 0.080 to 0.102, and a magnitude 7.5 star's twofold, so
the stars' limit would deepen by half a magnitude where the sky brightens,
the opposite of what a brighter sky does to the eye.  The galaxy was drawn
so before, and its band raised the faint stars on it (below).

### The response: threshold mapping

Ward (1994)'s principle: a difference just visible in the scene should be
just visible on the display.  The night sky's light `x` (pre-exposed, in
exposure units) shows as `S(G·x)`, S the output transform (the tone map,
then sRGB's encoding: `screen.js`), so a difference of the eye's
threshold, `C·x`, is one screen step (1/255) where `S′(G·x)·C·G·x = 1/255`
(`extendedGainDark` solves it by bisection in the toe).  In the toe, while N is under sRGB's linear part, S is
`12.92·6.25·(G·x)²`, so `S′·G·x = 2·S` and the sky shows `1/(2C)` of a
step: 5 of 255 for C = 0.1, dark grey, at `G·x` = 0.0156.  With x the dark
site's sky at the dark-adapted gain (0.0072), **G = 2.15**
(`EXTENDED_GAIN_DARK`).  The screen's step stands for the viewer's own
threshold, which near black is one or two steps; G goes as its square root
(2.15 to 3.0).

Before the screen was encoded S was N alone, and the same mapping gave
`12.5·C·(G·x)² = 1/255`: `G·x` = 0.056, G = 2.19, and the sky the same 5
of 255.  The screen values are the same, as the mapping says they should
be: exactly while the sky shows 10 of 255 or less (sRGB's linear part:
22 mag/arcsec² and fainter), within a step to 21.0, and a little under
brighter, where sRGB's power takes over (43 against 47 at 20.5).  G·x is
what the mapping fixes, so G is the dark gain's complement: 0.61 with the
gain held at 4e6, 2.15 with it at 1.13e6.

| Total sky, mag/arcsec² | 20.0 | 20.5 | 21.0 | 21.5 | 22.0 | 22.5 |
|---|---|---|---|---|---|---|
| At 1.13e6 | 0.046 | 0.029 | 0.018 | 0.011 | 0.0072 | 0.0046 |
| On screen (of 255), the stars' gain alone | 30 | 16 | 7 | 3 | 1 | 0.4 |
| On screen, the eye's response (G = 2.15) | 68 | 43 | 25 | 12 | 5 | 2 |
| Before the encoding, at 4e6: the stars' gain alone / the response (G = 2.19) | 31 / 80 | 16 / 47 | 7 / 26 | 3 / 12 | 1 / 5 | 0.4 / 2 |

G applies where the eye is rod-adapted (`extendedGain`): the adapted
luminance is `METER_KEY` over the gain, 7.1e-3 cd/m² at 1.13e6 (just
inside the mesopic range, so 2.14 there, 0.4% under G; 2e-3 at 4e6
before), and G is blended in from the CIE's mesopic range (5 to 0.005
cd/m², in log luminance), so it is 1 by day and in civil twilight (gain
under 1,600) and 1.15 at nautical twilight looking away from the Sun
(7,700), where the
night sky is far under the twilight's light anyway.  And it is 1 where
the frame is a photograph of the galaxy from outside (rule 10: the
galaxy's `outsideWeight`), not an eye.  And per pixel it is the rods':
the night sky's light at a pixel takes G by the share of it the rods see
(`scotopicWeight` of its own luminance, as its grey below), so light the
cones see takes the stars' gain.  That is the inner zodiacal light near the
Sun, 0.03-2 cd/m² within 10° of it from 1 AU: with G whole it was raised
as if the rods pooled it, and its white core was a degree or two wider.

**Composition.**  The night sky's display values are added to the image of
the stars and bodies, to white at most (`displaySum`), in linear display
values, and the sum is encoded (the atmosphere pass's `overNight`, then
`encodeOut`):

    screen = srgbEncode(min(N(scene) + N(G · grey(night)), 1))

So a star's light over the night sky is its light over black, as the star
field is calibrated: the limit at a dark site, whose sky this is.  Its step
in the screen's encoded values is smaller over the sky than over black
(the limit star's 20 of 255 over black is 18 over the dark sky's 5), as
a step of light is against a brighter background; while the screen took
stored values the sum was of those, and the step the same.
On a brighter background (the band, a moonlit sky) a real eye's point
threshold rises (Crumey 2014: as (1 + √(kB))²); that is the next refinement,
and it would hide stars, never raise them.  The meter reads `scene + night`,
the physical light, unscaled (uDebug 7), so the eye adapts to the night
sky's light and the gain is the light's, not the response's.

**Scotopic colour.**  Rods see no colour.  The night sky's light is
greyed by how far its own luminance is under the cones' threshold
(`scotopicWeight`, the CIE mesopic range): the band, at 1e-4 to 1e-3
cd/m², is fully grey, as it is to the eye (the Purkinje regime).  Only the
night sky's light is greyed: the stars (the eye does see the brightest
ones' colours) and every lit surface keep theirs, and by day and in
twilight the night sky's light is under the display's step whatever its
colour.  From outside the galaxy (a photograph) it keeps its colours.  The
rods' spectral sensitivity (blue brighter, red darker: the Purkinje
shift's brightness) is not modelled: the grey is the photopic luma, the V
band the calibration is in.

### The night sky's own light

All in exposure units at Earth's keyed exposure, pre-exposed as the stars
are, and through the air's transmittance (composition.md):

- **Airglow** (`nightSky.js`, earth/index.json `atmosphere.airglow`): 22.4
  mag/arcsec² in V at the zenith from a layer at 90 km, 10 km thick.  Its
  path along a ray is the layer's chord (`airglowPath`): 1 at the zenith,
  the van Rhijn factor toward the horizon (1.9 at 60°, 3.3 at 75°, 6.1 at
  the horizon, before the air's extinction), finite at its limb seen from
  orbit, none on a ray that ends on the ground.  Only where a body has it
  (Earth), where the atmosphere pass runs, and within 20 of the body's
  radii: the chord is a difference of squares of the eye's distance, which
  float32 loses from farther (a speck of it at Earth's place, from 1 AU).
- **The zodiacal light and the gegenschein**: sunlight scattered by the
  interplanetary dust, a 3D cloud integrated along each view ray from
  wherever the camera is (`nightSky.js` `ZODIACAL_CLOUD`, `zodiacalAlong`).
  The cloud is Kelsall et al. (1998)'s smooth one, fitted to COBE/DIRBE:
  density ∝ r^−1.34, its "widened fan" profile across its symmetry plane,
  which is inclined 2.03° to the ecliptic (node at 77.7°).  Sunlight falls
  as r^−2 and the dust scatters it by Hong (1985)'s three-lobe phase
  function (forward-peaked, with a backward lobe for the gegenschein).
  With the ray's closest approach b to the Sun, a point on it is at r = b·sec
  φ and the integrand is b^−2.34·cos^1.34 φ·fan·phase dφ, smooth in φ, so 32
  midpoint steps over φ take it from any viewpoint.  It is normalised to
  Leinert et al. (1998)'s 215 S10⊙ (21.95 mag/arcsec²) at 90° from the Sun
  in the ecliptic, from 1 AU.  The rest of their table, as recalled and fitted
  (kept as `LEINERT`, `leinertS10`, for the tests), it reproduces within 10%
  from 90° to the gegenschein and toward the poles (61 S10⊙ at the
  ecliptic's poles against 64; 138 at 150°, 174 in the gegenschein), and
  20-30% over it from 15° to 60° along the ecliptic (2,650 at 30° against
  2,000).  Off the ecliptic near the Sun (30° from it, 30° up) it is half
  the fit's, whose fall-off with latitude was one exponential for every
  elongation; the cloud's fan is the measured shape.  It is gone past the asteroid belt (3.3-5.2 AU; Pioneer 10
  lost it beyond 3.3, Hanner et al. 1974), and held inside 2 solar radii
  of the Sun (0.5° from 1 AU), where the Sun's disc is.  Off 1 AU and off
  the plane it is what the cloud gives, not a table moved: from 2 AU it is
  a lens round the Sun along the ecliptic, 2.4 mag fainter at a given
  elongation (b^−2.34); from 5 AU, 6 mag fainter, and the gegenschein gone
  (31.9 mag/arcsec² at the antisolar point); over the ecliptic's pole,
  fainter and rounder.
  The integral costs 32 steps a pixel, so it is drawn into a cache at a
  quarter of the frame's size (at most 270 rows; `ZodiacalLight.js`), which
  is rendered again only when the view has changed by more than it can
  show (`viewCache.js`; [cost](#cost-by-day-and-with-time-running)).  It is
  the one part of the night sky's light over the meter's floor: within
  about 25° of the Sun at 1 AU, so a field with the Sun in it adapts to it
  (measured below).
- **The integrated starlight**: the galaxy's march (MilkyWay.md), less the
  share the catalogue draws as points (MilkyWay.md, "Double counting").

At the zenith of a dark site, away from the ecliptic and the band, they sum
to 21.7 mag/arcsec² (`nightSky.test.js`): a dark site between solar
minimum (21.9-22.0) and maximum (21.3-21.5).

### Round the Sun: the rim and the jump

On #187's preview, flying out from the Sun 24° over the ecliptic, the
light round the Sun was fine at 94 and 101 Gm, a grey disc of 5° radius with a
hard rim at 120 Gm, and a white blob 15° across at 319 Gm.  Two causes,
reproduced at 1440×900:

- **The rim was the first cut's elongation hold.**  Its fit to Leinert's
  table, held flat inside 3° of the Sun, drew a plateau with an edge
  wherever the gain showed it, and moved from 1 AU by r^−2.3 it was the
  same shape from anywhere, too large off the plane.  The 3D cloud has no
  hold but the Sun's own 2 radii, so it has no edge: from 0.8 AU, 24° up, a
  lens round the Sun along the ecliptic (`nightSky.test.js` holds its
  log-log profile smooth from 2° out, from 0.8 to 5 AU and off the plane).
- **The jump is the meter's**, on `main` as well: the Sun's disc brings
  the gain down as it grows on screen from 8 to 32 px (rule 6,
  `luminousDiscGain`), blending in log gain over nine decades, from the
  dark-adapted field's to the disc's own.  So the gain changes 25-fold
  between 101 and 120 Gm, as the disc goes from 15.6 to 13.2 px on a 1440
  px screen: 6,400 → 161,000 on `main`, 400 → 9,200 with the zodiacal
  light (it is light in the field, so the meter reads it).  What #186 added
  is something to see at the higher gain.  The blend's width is the
  meter's, unchanged here: easing it over a wider range of disc sizes is a
  follow-up for the meter.

What remains bright is the light that is bright.  The inner zodiacal light
and the F-corona are 12-16 mag/arcsec² within 10° of the Sun from 1 AU,
100-10,000 times the night sky, and in a field the eye has adapted to
darkness (the Sun's disc under 8 px, as it is from beyond about 1 AU on a
laptop's screen) they show white within 5-8° of it: from 2 AU, 17
mag/arcsec² 5° from the Sun and 19.4 at 12°; from 5 AU, 18.5 at 5°.  A real
eye there would be dazzled by the Sun, which would hide most of it: the
Sun's veiling glare is drawn now, within 4.65 AU of it ([Sun.md,
glare](Sun.md#glare)), 1e-3 of the disc's radiance 1° off and 5e-6 at
10°.

**Its orientation is the ecliptic's.**  Read back from the GPU in the
review's views at 1000×600 (and after a resize from 500×500 to 1200×500),
the cache matches `zodiacalAlong` texel by texel within 0.3%, and the
lens's long axis, from its second moments, lies along the ecliptic at the
Sun: 88° from the screen's horizontal at 222 km, 83° at 4.6 and 78 Mm
(the ecliptic runs up the screen there, so the lens is a tall ellipse),
12° in a view from 1 AU with Earth in front of the Sun (the ecliptic at
11°).  With the Sun hidden there the gain is 1.9e5, and along the ecliptic
the light is 8e-10 B☉ (12.1 mag/arcsec²) 2° from the Sun, 1e-10 (14.4) at
5°, 2e-11 (16.2) at 10° and 3e-12 (18.1) at 20°: the F-corona's and the
inner zodiacal light's measured run, ε^−2.3 to within 2×.  So the core is
white to about 7° along the ecliptic.  Across it the model is too flat
near the Sun: 5 times fainter than along it at 2-5°, where the F-corona is
nearly round (1-1.5 at 7-20 solar radii) and flattens to about 2 by 10-20°.
Kelsall's fan was fitted from 1 AU, in the infrared; a cloud that rounds
up inside 0.2 AU is a follow-up.

### Cost: by day, and with time running

On #187's preview, looking at the Sun from Earth's surface by day with time
running at −2 minutes a second, a Mac's GPU drew 18-19 frames a second.
The sky turns with time, and the galaxy's march was rendered again on any
change of view, so every frame, by day as by night, for light a billionth
of the frame's.  Three changes (ThreeUi `_updateNightSkyShown`,
`viewCache.js`):

- **Skipped where it can't show.**  Each frame the night sky's brightest
  possible light (the galaxy's brightest from anywhere, 1e-6 at Earth's
  keyed exposure; the zodiacal light toward the Sun, `zodiacalBrightest`,
  from where the camera is; airglow at the horizon, 7× its zenith) times
  the exposure and G is set against half a screen step,
  `sceneOfScreen(0.5/255)` = 0.0049 through the tone map and sRGB's
  encoding (0.018, √(0.5/255/6.25), through the toe alone before the
  screen was encoded).  Under it nothing is drawn: no march, no
  zodiacal cache, no airglow path, and the pass's night term is zero.  By
  day (gain 1) the brightest is 1.3e-3 (the zodiacal light held at 2 solar
  radii, 4e7 S10⊙), 4 times under (14 before the encoding); it is drawn
  from a gain of about 4, early in civil twilight (14 before, late in it).
- **Re-rendered when the view changes by more than the cache shows**: the
  view turned half a texel, the camera moved (a micro-kiloparsec for the
  march; a thousandth of its distance from the Sun for the zodiacal
  light), or the projection changed.  From the ground at −2 min/s the sky
  turns 1.5e-4 rad a frame at 60 frames a second, so at 1080p the march
  (540 rows over 45°) is rendered every 5 frames, not every frame.
- **The zodiacal light at a quarter of the frame's size** (at most 270
  rows), in its own cache, so its 32 steps a pixel are paid once per view.
- **Skipped where the ground fills the view** (`viewCache.js`
  `raysAllHitSphere`): from the surface looking down, the view's four
  corner rays all meet the body's sphere, and nothing beyond it shows.
  Only under the body's airglow layer: from over it (Earth's night side
  from orbit) the layer's light is between the eye and the ground.
- **Not even compiled in where it can't show.**  The atmosphere pass's
  night-sky code (the light from beyond, airglow's path, the eye's
  response) is under `#if NIGHT_SKY`, set only while the night sky is
  shown.  So by day, and with the ground filling the view, the pass is the
  one it was before #186: on a GPU that allocates registers for a
  shader's worst path, values held live across the scattering's loops cost
  occupancy even when a uniform's branch skips them.  three keeps both
  programs once built, so the switch at dusk costs one compile.
- **The galaxy's composite draws nothing in the HDR path.**  Its draw is
  what runs the march, and the pass draws its light, so in the HDR path it
  is drawn with no vertices (an empty draw range), not as a full-screen
  triangle with its colour writes off.

#187's second review measured about 20 frames a second on the surface
looking down on a Mac, against 30-40 on `main`.  Counted per frame on
SwiftShader at 1000×600 over 12 frames at −2 min/s (draw calls,
framebuffer binds, readbacks), the change was already under `main`'s
counts: 37.3 draws and 5.1 binds against 38.3 and 7.1 by day looking down,
and no march.  What was left was per pixel: the pass's night-sky code,
compiled in by day.  Now it isn't, and every pixel of a daytime or
ground-filled frame runs `main`'s pass.  SwiftShader can't time a GPU's
occupancy; the preview is the check.

Measured on SwiftShader at 800×500 over 32-40 frames at −2 min/s: by day
`main` marched the galaxy in every frame (40 of 40) and this change in
none, with no zodiacal render; with the night sky shown, `main` 32 of 32,
this change 2 of 32, and one zodiacal render.  SwiftShader's frame times
don't resolve it: every fourth frame its time is the meter's synchronous
readback of its 32×32 float target (2.2-3.8 s there, on `main` too), the
rest 15-60 ms.  On a real GPU that readback is a pipeline stall every
fourth frame; it is asynchronous now ([the meter's
readback](#the-meters-readback)).

### Measured

These are #186's, before the screen was sRGB-encoded: its screen values are
stored values, through the toe alone, at a dark gain of 4e6 and G = 2.19.
The calibration since keeps the dark sky's and the limit star's screen
values ([calibrated on the screen](#calibrated-on-the-screen)); they want
measuring again.

SwiftShader, 480×300, Cesium's layers off, `main` at bc018a0 against this
change, 2026-07-15 04:43 UTC (local midnight at 70.8° W, the night after
new moon), each view settled and its gain then held at the meter's goal.
The dark site is Cerro Tololo (−30.2°, 2,200 m).  "Sky" and "band" are the
median and the 99th percentile of the display's luma with the star points
hidden; stars are counted to magnitude 6.5 (6.0) when their step on screen
over what's under them (rendered with the points and without) is 10 of 255
or more.  Space views look toward the galactic centre (70° fields) from the
Sun's side away from it ("the Sun behind") or toward it ("the Sun in
view", 5.6° off the field's centre), in the ecliptic or 45° over it; "over
the ecliptic, the Sun in view" looks 10° off the Sun.

| View | Gain, before → after | Sky / band, of 255 | Stars to 6.5 (6.0) over 10 / in view |
|---|---|---|---|
| Dark site, toward the centre (70° field, the centre 65° up) | 3.93e6 → 3.93e6 | 1.4 / 9 → 18 / 57 | 950 (587) → 898 (587) / 1,031 (610) |
| The same, galaxy hidden | 3.93e6 → 3.93e6 | | 896 (587) → 893 (587) |
| Dark site, the zenith (90° field) | 3.93e6 → 3.93e6 | 1.1 / 9 → 15 / 54 | 1,111 (784) → 1,015 (753) / 1,382 (822) |
| The same, galaxy hidden | 3.93e6 → 3.93e6 | | 1,007 (751) → 1,012 (752) |
| Space, 0.8 AU, the Sun behind | 4e6 → 4e6 | 1.1 / 10 → 12 / 61 | 1,260 (741) → 1,215 (741) / 1,281 |
| Space, 1 AU, the Sun behind | 4e6 → 4e6 | 1.1 / 10 → 6 / 54 | 1,252 (741) → 1,216 (741) / 1,281; galaxy hidden, 1,220 → 1,211 |
| Space, 1 AU, the Sun 90° off | 4e6 → 4e6 | 1.1 / 10 → 12 / 64 | 1,237 (741) → 1,218 (741) / 1,281 |
| Space, 2 AU, the Sun behind | 4e6 → 4e6 | 1.1 / 10 → 2 / 46 | 1,260 (741) → 1,216 (741) / 1,281 |
| Space, 5 AU, the Sun behind | 4e6 → 4e6 | 1.1 / 10 → 1 / 44 | 1,260 (741) → 1,218 (741) / 1,281 |
| Space, 1 AU over the ecliptic, the Sun behind | 4e6 → 4e6 | 1.1 / 10 → 3 / 47 | 1,260 (741) → 1,218 (741) / 1,281 |
| Space, 2 AU over the ecliptic, the Sun behind | 4e6 → 4e6 | 1.1 / 10 → 1 / 45 | 1,260 (741) → 1,216 (741) / 1,281 |
| Deep space, 4.7 AU, away from the Sun (45°) | 4e6 → 4e6 | 0.2 / 1 → 0 / 3 | 694 (409) → 694 (409) / 694 |
| Space, 0.8 AU, the Sun in view | 4e6 → 3.2e5 | 1.1 / 10 → 1 / 243 | 1,267 → 118 / 1,282; limit 3.8 |
| Space, 1 AU, the Sun in view | 4e6 → 5.8e5 | 0.9 / 9 → 2 / 246 | 1,211 → 184 / 1,282; limit 4.4 |
| Space, 2 AU, the Sun in view | 4e6 → 2.9e6 | 1.1 / 11 → 5 / 251 | 1,267 → 959 / 1,282; limit 6.1 |
| Space, 5 AU, the Sun in view | 4e6 → 4e6 | 1.1 / 11 → 2 / 178 | 1,266 → 1,213 / 1,282 |
| Space, 1 AU over the ecliptic, the Sun in view | 4e6 → 1.0e6 | 0.9 / 10 → 3 / 246 | 1,429 → 379 / 1,432; limit 5.0 |
| Space, 2 AU over the ecliptic, the Sun in view | 4e6 → 4e6 | 0.9 / 10 → 6 / 247 | 1,429 → 1,344 / 1,432 |
| Earth's night side from 20,000 km, the Sun 17° off Earth | 1.9e5 → 1.2e5 | | 35 → 20 / 677 |
| Day (the Sun 36° up), civil and nautical twilight (−4°, −10° toward and away from the Sun), the Moon at quarter | 1, 4.02, 180, 7,720, 1.33: unchanged | | no pixel more than 1 of 255 apart |
| The LDR fallback (`?hdr=0`), the zenith | 3.93e6 | 2.9 / 17 → 2.2 / 21: the galaxy less the catalogue's share; no night-sky light | 1,327 → 1,331 |

- **The band shows** from the dark site, grey, over a dark-grey sky:
  its brightest, south of the plane toward the centre, 54-57 of 255, the
  sky 15-18.  The night sky's light read back alone (`uDebug` 8): the
  darkest sky 21.7 mag/arcsec² (airglow, the zodiacal light near the
  ecliptic, the starlight), the band 20.3 total.  From space at 1 AU the
  sky is dark between the band and the zodiacal light; from 2 and 5 AU,
  and over the ecliptic, the zodiacal light fades (the darkest sky 23.5-24
  mag/arcsec²) and the band is what's left.
- **The gain holds**: 3.93e6 at the dark site and 4e6 in space wherever the
  Sun is out of the field, from 0.8 to 5 AU and over the ecliptic, as
  before.  The night sky's light is under the meter's floor everywhere but
  near the Sun.
- **The stars are as calibrated.**  With the galaxy hidden the counts are
  the same, before and after, to the display's rounding (a star at the
  10-of-255 threshold can lose a step in the sum's 8 bits): the night
  sky's light is added over the stars in display values, so a star's step
  is its step over black.  With the galaxy shown, `main`'s counts were
  3-10% higher, because its band, in the scene buffer, raised the faint
  stars on it through the toe (PLAYBOOK, "A pedestal under a tone map's
  toe").  Magnitude 6.5 still just shows: the limit is 6.50 at the dark
  site.
- **With the Sun in the field** the inner zodiacal light, 12-16
  mag/arcsec² within 10° of it from 1 AU, is over the meter's floor, and
  the field adapts to it: from 0.8 AU the gain is 3.2e5 (limit 3.8), from
  1 AU 5.8e5 (4.4), from 2 AU 2.9e6 (6.1); from 5 AU and from 2 AU over
  the ecliptic it is under the floor's reach and the gain holds 4e6, the
  lens round the Sun white within a few degrees of it ([round the
  Sun](#round-the-sun-the-rim-and-the-jump)).  Earth's night side with the
  Sun beside it adapts 1.5× lower.  That is light in the field, as the
  eye's veiling glare round the Sun (drawn since [#168](https://github.com/celestiary/web/issues/168): Sun.md) is, and brighter
  there.
- **Day, twilight and the Moon are unchanged** to the pixel, and `yarn
  parity` passes (23 views, 124 checks).

### Sources

As recalled; the sandbox reaches neither ADS nor the journals, so each
should be checked before anything leans on it to better than 20-30%:

- Barlow, H. B. 1958, J. Physiol. 141, 337: spatial summation at
  different background intensities (Ricco's area for rods).
- Blackwell, H. R. 1946, JOSA 36, 624: threshold contrasts by target size
  and background luminance.
- Crumey, A. 2014, MNRAS 442, 2600: the threshold model for astronomy,
  the field factor.
- Ward, G. 1994, Graphics Gems IV: the contrast-based scale factor
  (threshold mapping).
- Ferwerda, J. A. et al. 1996, SIGGRAPH: a model of visual adaptation for
  image synthesis (rods and cones, scotopic colour).
- Jensen, H. W. et al. 2001, SIGGRAPH: a physically based night sky model
  (airglow, the zodiacal light, the Milky Way, scotopic tone mapping).
- CIE 191:2010: the mesopic range, 0.005-5 cd/m².
- Leinert, Ch. et al. 1998, A&AS 127, 1: the zodiacal light's table,
  airglow and the integrated starlight.
- Leinert, Ch. et al. 1981, A&A 103, 177 (Helios): the zodiacal light's
  r^−2.3, which the cloud's r^−1.34 gives (b^−2.34 along a ray).
- Kelsall, T. et al. 1998, ApJ 508, 44 (COBE/DIRBE): the smooth cloud,
  its density's power, widened fan, inclination and node.
- Hong, S. S. 1985, A&A 146, 67: the three-lobe Henyey-Greenstein phase
  function for the visible.
- Hanner, M. S. et al. 1974, JGR 79, 3671 (Pioneer 10): no zodiacal light
  past 3.3 AU.
- Benn, C. R. & Ellison, S. L. 1998, New Astron. Rev. 42, 503; Krisciunas,
  K. 1997, PASP 109, 1181: the dark sky's V brightness and its solar cycle.

## Cesium in the same units

Cesium renders in its own (shadow) context; portal-netgl replays its GL calls
into celestiary's.  What reaches celestiary is Cesium's final draw to its
default framebuffer.

**Cesium's frame goes through 8-bit buffers.**  With `highDynamicRange` off (its
default), Cesium draws the scene into its globe-depth framebuffer, which is
`UNSIGNED_BYTE` unless HDR is on (`GlobeDepth.js`: `pixelDatatype = hdr ?
HALF_FLOAT : UNSIGNED_BYTE`), then copies that to the screen
(`Scene.js`, `globeDepth.executeCopyColor`).  So whatever a Cesium shader
writes is clamped to [0, 1] and quantized to 8 bits before netgl ever sees it;
portal-netgl carries the copy's values faithfully into a float target, but
they are already LDR.  Turning Cesium's HDR on makes its buffers float, but
also forces its own tone-mapping stage (there's no "none" tonemapper), and
decodes its imagery by a 2.2 power, not sRGB's curve.  So Cesium's layers
hand over values that fit in [0, 1], encoded so celestiary can recover
exposure units exactly, each body's imagery lit in linear light as
celestiary's own texture is ([colour spaces](#colour-spaces)):

- **Moon and Mars** (`sunlitShader`): `albedo · lambert` (with a night
  floor), at most 1, log-encoded (CESIUM.md, "Precision"); the albedo is
  Mars's imagery decoded by sRGB's curve, the Moon's linear map as stored;
  the decode multiplies by the body's gain, `DISPLAY_GAIN · textureGain /
  imageryScale`.  (They first returned `N(v)` of
  their exposure-unit value, which the decode inverted with `N⁻¹`; #141's review
  made every body one path, and the 8-bit Neutral round trip had lost
  highlights.)
- **Earth**: Cesium's globe lighting is its own (`GlobeFS.glsl`): from orbit it
  adds its ground atmosphere and applies `1 − e^(−2x)`; below ~10,000 km from
  Earth's centre (`lightingFadeOutDistance`) the ground atmosphere fades out
  and the lit imagery is written as it is; and its day side is flat
  (`clamp(5·lambert + 0.3)` without terrain normals, `0.9·lambert + 0.3` with
  them).  None of that is celestiary's lighting or in its units.  The matching
  path: Cesium draws only the lit surface, `albedo × lambert`, its imagery
  decoded from sRGB before it is lit and the result sRGB-encoded for the
  8-bit frame (our patch's `globe.imagerySrgb`; CESIUM.md, "Patching
  Cesium"), which the decode inverts (its light at
  intensity 1, `lambertDiffuseMultiplier` 1, `vertexShadowDarkness` 0, ground
  atmosphere, fog and water effect off: the water effect's glint lit the
  sunward ocean up to twice celestiary's), which is at most 1 for any albedo,
  and celestiary
  multiplies by `DISPLAY_GAIN` to reach exposure units.  Earth's sky and
  ground haze then come from celestiary's atmosphere pass, over Cesium's globe
  as over its own, as Mars's already do (`bodies.js` `atmosphere: false`).
  One atmosphere model, in one set of units, on both sides of the swap: which
  PR B needs, since Cesium's sky is display-referred and would cover the
  daytime Moon and the stars with its own alpha.

Compositing: each Cesium frame now draws into `_cesiumRT`, an RGBA8 target
cleared to transparent black, with its own depth-stencil: celestiary's depth
is copied in (for the stencil shell's depth test), the shell writes the
stencil, and Cesium's frame is clipped to it.  Then a fullscreen pass
composites `_cesiumRT` into `_sceneRT`, the same for every body: `rgb ×
bodyGain`, opaque, with the terrain's distance from alpha as depth
(CESIUM.md).
Cesium's frame no longer clears `_sceneRT`'s depth, so the depth save and
restore around each frame go.

**Emitted light doesn't fit that frame.**  The frame holds a lit surface, at
most 1; Earth's night lights are ~4.5e-5 of a lit white at the keyed exposure
and are meant to be seen at the night side's gain (up to 4e6), under one
level of the day's 8 bits.  So they are a second Cesium frame, the night
imagery on black (sRGB-encoded, as the day frame), decoded by a pass that
adds them to `_sceneRT` as `decoded × nightFactor × NIGHT_LIGHT_RADIANCE ×
toneMappingExposure`,
the form celestiary's own surface shader has, before the atmosphere pass and
the meter ([CESIUM.md, night lights](../../CESIUM.md#night-lights)).

## Fallback: no float render targets

Rendering to RGBA16F needs `EXT_color_buffer_float` (WebGL2; it covers half
floats) or `EXT_color_buffer_half_float`.  Nearly every WebGL2 device has one,
mobile included, but without either the target is incomplete and draws
nothing.  So `ThreeUi` checks at start-up and, without one (or with `?hdr=0` in
the URL, for testing), keeps the old order: an RGBA8 `_sceneRT`, Neutral in
the scene pass, `sceneReferred` off, Cesium composited undecoded, and the
atmosphere pass adding `N(sky)` to the display-space scene with no final tone
map.

## Steps

1. This doc.
2. The buffer and the tone map: RGBA16F `_sceneRT`, exposure-only scene tone
   map, `N` at the end of the atmosphere pass, `sceneReferred` on the
   display-referred materials, `_cesiumRT` and the decode (with `N⁻¹` for every
   Cesium body at this step, Earth still Cesium's own display values), the
   fallback.  The sky still `1 − e^(−S)`, converted with `N⁻¹`, so the look
   holds while the buffer changes.
3. The sky in exposure units.
4. Earth's Cesium layer on the matching path, under celestiary's atmosphere.

After each: rebuild, `yarn parity`, the screenshot set, and compare with the
baseline numerically.

## Verification

- A fixed set of views on main and after each step, 480×300 on SwiftShader:
  Earth from 20,000 km (day side, and at 90° phase), Earth's surface at midday
  and at twilight, the Moon, Mars, Saturn with its rings, the Sun, a star field
  from 100 AU, and #86's daytime-Moon permalink; Cesium's layers on (the
  default) and forced off.  Per view, the median luma of each region and the
  median per-pixel ratio after/before.  Target: within ±5% where the sky
  doesn't change model.
- `yarn parity`, before and after.
- Unit tests: `N` and `N⁻¹` in JS (`hdr.js`, mirroring the GLSL), round trips
  and known points; the sky's scale (`exposure.js`).
- Not verifiable in the sandbox: a real GPU's float targets and blending, and
  mobile.  The fallback is exercised with `?hdr=0`.

## Results

SwiftShader, 480×300, against `main` at the same commit.  "Pixel ratio" is
the median per-pixel luma ratio after/before over the region (bodies: the
pixels over luma 12 of 255); "mean" is the ratio of mean luma, which the
star field moves.  `off` forces Cesium's layers off (celestiary's own
bodies); `on` is the default, Cesium where it's in range.

| View | Region | Pixel ratio | R / G / B | Mean |
|---|---|---|---|---|
| Earth, 20,000 km, 25° phase, off | lit | 1.000 | 1.00 / 1.00 / 1.14 | 1.04 |
| Earth, 20,000 km, 90° phase, off | lit | 1.000 | 1.00 / 1.00 / 1.00 | 1.06 |
| Earth's surface, Sun 50° up, off | sky | 1.059 | 0.88 / 1.06 / 1.27 | 1.07 |
| | sea | 0.884 | 0.63 / 0.89 / 1.08 | 0.94 |
| Earth's surface, Sun 3° down, off | sky | 0.715 | 0.74 / 0.71 / 0.44 | 0.78 |
| | glow | 0.962 | 1.05 / 0.93 / 0.57 | 1.01 |
| The Moon, 5,000 km, quarter, on and off | lit | 1.000 | 1.00 / 1.00 / 1.00 | 1.03 |
| Mars, 12,000 km, on and off | lit | 1.000 | 1.00 / 1.00 / 1.00 | 1.02 |
| Saturn and its rings | lit | 1.000 | 1.00 / 1.00 / 1.00 | 1.06 |
| Star field, 100 AU, labels and asterisms on | all | 1.000 | | 1.05 |
| Daytime Moon, quarter, Sun and Moon 45° up, off | sky | 0.904 | 0.64 / 0.90 / 1.12 | 0.91 |
| | Moon | 1.038 | 1.01 / 1.04 / 1.12 | 1.03 |

- **Bodies without sky over them are unchanged**: every lit body's pixel
  ratio is 1.000, on either side of the swap.  Cesium's frames decode
  exactly (`N⁻¹` of `N`).
- **The star field's mean rises 3-6%** (the "mean" column of the space
  views; 12% in the densest field, behind the Sun): single stars are exact,
  but overlapping glows now add in linear light before the tone map, and
  the toe's inverse is square-root-like, so a pair tone-maps brighter than
  their old clamped sum (+13% in pixels of luma 20-80, -11% in the few over
  160, label edges over glows).  PR B replaces the stars' values anyway.
- **The sky changes model, as expected.**  The midday sky is 6% brighter in
  luma and more saturated (red 0.88, blue 1.27): `1 − e^(−S)` desaturated
  it, compressing the strong blue channel more than the weak red, and PBR
  Neutral doesn't.  Twilight is 29% dimmer, with the least blue left:
  Neutral's toe crushes dim values (the worked number above).  The sea
  under the midday haze is 12% darker (its haze is sky, and redder before).
- Earth's night lights (celestiary's only then; Cesium's now draws them, #93, [CESIUM.md](../../CESIUM.md#night-lights)) and the Sun's glow ring are
  unchanged.  The Sun's disc is black in SwiftShader on `main` and here
  alike.

**Across the swap** (Cesium's layer over celestiary's own, per view): on
`main` the Cesium-drawn Earth differed wherever its own atmosphere showed,
up to 2× (the midday sea 2.02, sky 1.47, the twilight glow 1.9; the daytime
Moon 0.69 behind Cesium's sky).  Now its sky and haze are celestiary's:
1.000 for the sky at midday and at twilight, 1.000 for the midday sea, and
0.966 for the daytime Moon (the Moon's own gap, CESIUM.md).  `yarn parity`:
Earth from orbit 0.990 in luma (was 0.975, with R/G/B 1.13/0.97/0.74, now
0.98/0.99/1.00), from 400 km at dusk 1.002 (was 0.899, 1.20/0.87/0.51, now
1.00 in each); the Moon (0.967) and Mars (0.990) as before.  Details:
[CESIUM.md, baselines](../../CESIUM.md#baselines-and-what-they-show).

The LDR fallback (`?hdr=0`) matches `main` exactly on the Moon and the star
field, and shows the sky as the HDR path does.

**Low over the day ground** (found on the preview, on a real GPU): once
Cesium's Earth was under celestiary's atmosphere pass, the day ground
washed out below ~40 km, to a yellow glow near the surface.  It did on
celestiary's own Earth too, on `main`; Cesium's own atmosphere had hidden
it on that side.  Two causes in the pass, both fixed: the eye-adaptation
boost covered the ground (over it, from 7.5 km, T was 0.094 instead of
0.87 / 0.75 / 0.50 in R / G / B), and the in-scatter table's ground slice
gave every ground ray the horizon's in-scatter (from 16 m the sky term over
the ground was 2.7 in exposure units, with T 0; now 0.001, with T 0.99).
See [composition.md](atmos/composition.md) and the `earth-low-land-day`
parity view.

**Terrain above the sphere's horizon** (found on the preview, in Canyon de
Chelly): with the wash-out fixed, terrain that rose above celestiary's
sphere's horizon, a ridge seen from a valley, was drawn as sky, cut off
along a straight line.  Nothing gave it depth, so the pass took it for
sky: T at its 0.08 floor and the full ray's sky over it (on a ridge near
Everest from 6.5 km: T 0.08, sky 0.35 / 0.69 / 1.16, the ridge's own
1.04 let through at 8%, against the valley floor's T 0.82 / 0.66 / 0.38).
Cesium's terrain distance now reaches the pass as depth
([CESIUM.md](../../CESIUM.md), terrain depth: until #392 in the frame's
alpha, now Cesium's own depth texture), and the pass hazes
the segment to it (composition.md): on a ridge 17 km off, T 0.96 /
0.91 / 0.79 and a sky of 0.07 / 0.16 / 0.33.  The `earth-ridge-day`
parity view looks up a valley at such a ridge and checks it against the
valley's ground in the same render: the ridge's median luma is 0.97 of
the ground's and its blue/red 0.99 of it (before, 0.69 and 2.24: sky).
The ground itself is hazed for its own distance too (from below 20 km
until #392, at any height since),
not the sphere's; over the Ganges plain, where they're the same, the
four Himalaya views read as before (T and sky within 0.01 across the
swap), and `earth-low-land-day` holds (0.969).

**Mars's horizon** (found on the preview): Mars's Cesium layer, a
tileset, didn't carry its terrain's distance (only Earth's globe did), so
its terrain above the sphere's horizon was drawn as sky (from 232 m: T
0.004, the full ray's sky over it).  And its terrain lies mostly below
Mars's datum: the ground sphere's depth, nearer, covered it, so the band
between the terrain's horizon and the sphere's read as ground with the
stars through it (T 0.79 over the star field), and with the camera below
the datum the tables had no rows for the eye and the ground's in-scatter
went to 0 (the view darkened).  Now Mars carries the distance too, the
sphere's depth isn't written under a terrain depth (that band is the
horizon's haze), and the eye is looked up from the sphere when below it
(since replaced: the ray from an eye below the sphere is marched to where
it leaves the sphere and the table taken from there; composition.md, "The
tables' domain").
Parity views `mars-low-horizon` and `mars-low-horizon-band`.

**Mars's near ridges** (found on the preview): a seam ran through near
terrain at the sphere's horizon, as if the far horizon showed through the
ridge (from 4.4 km, one row on the line: T 0.754 and sky 0.156 against
0.829 and 0.111 a row away), and low over Mars the near ground had no
haze.  The pass had cut the table's in-scatter and depth at the surface;
the table's rays end at the sphere or the top, sky above the line and
ground below.  The surface's segment is now marched (composition.md): on
that row T 0.826 and sky 0.116, smooth.  Not Cesium's alpha: the decode
draws every body opaque.  And every Cesium body now takes one path
(CESIUM.md, architecture).
