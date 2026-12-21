# Volumetric clouds up close

Earth's clouds from inside the atmosphere (#169, under #111): where the
far-field cloud shell (#88, [Planet.md, clouds](../Planet.md#clouds)) fades
out on the way down, a ray-marched cloud layer takes over, seeded by the
same day's NASA GIBS coverage map, so the volumes stand where the satellite
saw cloud.  Lit by the Sun through the atmosphere's transmittance, by the
sky's diffuse light from the atmosphere's multiple-scattering table, and by
their own multiple scattering, in exposure units, and composited by the
atmosphere pass in its aerial perspective.  Code: `js/scene/clouds/`
(`CloudVolume.js` the pass, `cloudPhysics.js` the model, `cloudNoise.js`
the noise, `cloudPhase.earth.json` the droplets' phase function from
`tools/clouds/miePhase.mjs`).

## What it draws

- **One layer, Earth's low clouds**, from 800 m to 2.4 km over the ground
  sphere (`EARTH_LAYER`), with convective towers to 9 km where the map's
  cloud is thickest (below).  WMO's low clouds have bases from the ground
  to 2 km: marine stratocumulus at 0.5-1 km with tops at 1-2 km, trade
  cumulus from 0.6 km to 2-3 km; a cumulonimbus tops out at the
  tropopause, 8-12 km in middle latitudes (WMO International Cloud Atlas).
  Middle and high cloud (altostratus, cirrus) is not drawn: the map can't
  tell it from low cloud (Follow-ups).
- **Where the map says.**  The coverage map (`CloudMap`: the day's GIBS
  true colour unmixed over the Blue Marble, 16 km a texel) is the seed.
  At a sample, the map's coverage c sets the threshold of a tiling 3D
  noise field (below, [the shape](#the-shape)), calibrated so that the
  sky seen from above is c: a texel of coverage 0.4 is 40% cloud, as the
  shell drew it, and the hand-off between the two keeps the sky's cloud.
  The noise is Schneider & Vos's (SIGGRAPH 2015, "The Real-Time
  Volumetric Cloudscapes of Horizon Zero Dawn"): a 128³ shape texture
  repeating every 12 km (Perlin dilated by Worley billows, equalised, and
  Worley at three frequencies) and a 32³ detail texture every 1.5 km.  Built in JS
  in a worker (`noiseWorker.js`, about a second of CPU on a laptop, three
  here; design/Transitions.md, "Off the travel's frames"), with the
  jitter's blue-noise tile; where there's no worker, or with
  `?cloudWorker=0`, here a slice a frame within a 6 ms budget, as before
  (that budget was 6 ms of every frame through the first flight to
  Earth).  The shell holds until they are in, then eases over to the
  volume in 1.5 s (`readiness`).
- **Type from the map's thickness.**  The map carries no cloud height, so
  the coarse coverage (its 128 km mip) picks the convective share: where
  the large-scale coverage is near 1 (thick, bright cloud over a wide
  area: a front, a storm), the layer's top rises toward the tower height
  in the columns where the shape noise is strongest, with the cumulus's
  denser water; elsewhere it is stratiform, flat-topped.  GIBS's cloud-top
  height and infrared products would seed the heights properly
  (Follow-ups).

## The model

Every constant is physical and cited; the look follows from them, but for
the cloud's shape, which is a noise field tuned by eye against photographs
and other renderers (below).

**The shape** (`extinction` in `CloudVolume.js`).  One signed field, d,
thresholded softly: the density is smoothstep(−0.05, 0.15, d) of the
type's extinction, and

    d = s − (1 − c^1.75) + 0.35·(Worley FBM − mean) − pen(h) + detail

where s is the equalised Perlin-Worley, the Worley FBM is the shape
texture's other three channels (its billows, 3, 1.5 and 0.75 km across),
and pen(h) a parabola in the height through the layer, h, least at 0.4 of
it (0.15 where convective) and 0.25 more over its lowest eighth.  The
detail is the detail texture's Worley FBM, its coordinates warped by the
shape's Worley, plus an octave at 3.1 times the frequency warped by the
first, its sign reversed at the base (wisps) and kept above (billows), at
0.28 in d, read only near the surface.  **The wisps** are a third octave,
at 8.7 times the detail's frequency and warped by the second, 0.12 in d,
read only in the soft edge: the edge is wide (0.2 in d, as volmetric_cloud's
is, 0.25), so a cloud's outskirts are a translucent band the fine octave
breaks into strands, where the first cut of this field (an edge of 0.07)
gave solid, chalk-like faces.  Half of their fineness is lost to the
half-size march (`?clouds=full` shows it).  This is the additive field of
shuya-tamaru's [volmetric_cloud](https://github.com/shuya-tamaru/volmetric_cloud)
and Lovis Odin's Cloud Lab (as ported in
[living-trees](https://github.com/lovisdotio/living-trees)): noise must beat
a threshold that rises away from the cloud's middle, so the tops come out
domed and the base flat, as a cumulus's is at its condensation level.

**The first cut multiplied instead** (Schneider & Vos's form): the density
was remap(s, 1 − c, 1) times a height profile flat from 0.1 to 0.85 of the
layer, then eroded by the detail's remap.  The shape's features were 6 km
across in a layer 1.6 km thick, so the noise hardly changed through it, and
the profile cut each blob at the layer's top and base: flat-topped columns
with vertical walls, the review's "pillboxes"
(`screens/clouds-shape/user-view-before.png`, the view from
https://celestiary.org/ at 30.6° N, 110.1° W, 1.9 km, 2026-12-14).  Halving
the shape's scale alone gave smaller blobs still flat-topped and smooth; the
subtracted profile rounds them, and the Worley billows and the warped
detail give them their lobes (`user-view-after.png`).

**Convective cloud** takes its top at the tower height (9 km) wherever the
large-scale coverage says it is convective, and its penalty is weaker in
those taller units, so the shape's strongest cells rise out of a deck as
towers.  The first try of the additive field kept the first cut's top per
column (rising with s), and with the penalty in that column's units the
field folded into ledges.

**The coverage's calibration.**  The billows and the detail widen a
cloud's footprint, so the threshold is c^1.75, not c: measured on a CPU
mirror of the field over a 48² grid of columns (a column cloud where its
optical depth exceeds 1), the sky covered is 0.10, 0.36, 0.60 and 0.79 for
c 0.1, 0.4, 0.6 and 0.8, against the first cut's 0.14, 0.48, 0.65 and
0.78.  That was before the wisps' wider edge, whose thin fringe adds
little optical depth.  The mirror was a scratch script, not kept; the calibration is
stratiform only (a convective region's c is near 1 anyway).

**The coverage map is read at its level 0 by name** (`textureLod`), as
are the noise textures.  The map has mipmaps, and a plain `texture()` in
the march's loop takes its level from the screen-space derivatives, which a
GPU leaves undefined inside the loop's divergent control flow: on an M2 the
march read a blurred level, whose coverage spread past each cloud, and the
additive field turned it into a speckled, terraced skirt round every cloud
(the review's "bubbles", 3.2 km over the sea off Baja on 2026-12-14; the
first cut's field turned the same low coverage into sparse specks, its
"stippled streaks").  SwiftShader computes the derivatives exactly, so no
headless frame showed it; the M2's frames, the per-frame march
(`?clouds=notemporal`) and Cesium on the page all did, which ruled out the
history and the guest page.  The noise is also sampled near the eye
(`noiseOrigin`, the eye snapped to the shape's period, which the detail's
octaves tile), not from the body's centre, where the finest octave's
coordinates reached a million texels.

**The light march's first tap** is 80 m through the detailed field, then
the shape's five geometric steps over the rest of the reach: the first
step had been a 31st of the reach, 190 m, longer than the billows, which
came out flat-lit.

**Extinction** from the liquid-water content and droplet size, σ = 3·Q·LWC
/ (4·ρ·r_eff), Q the extinction efficiency, 2 for droplets much larger
than the wavelength (the extinction paradox; the Mie computation gives 2.09
at 10 µm): stratocumulus at 0.3 g/m³ and 10 µm is 45 per km, cumulus at
0.7 g/m³ and 12 µm 90 per km (`extinctionCoefficient`, `CLOUD_TYPES`;
Stephens 1978, J. Atmos. Sci. 35, 2111; Miles, Verlinde & Clothiaux 2000,
J. Atmos. Sci. 57, 295; Han, Rossow & Lacis 1994, J. Climate 7, 465;
Warner 1955; Lawson & Blyth 1998).  Water absorbs nothing in the visible
(Hale & Querry 1973): single-scattering albedo 1.

**The phase function** is Mie's, not a guessed lobe: `tools/clouds/miePhase.mjs`
runs Bohren & Huffman's BHMIE over a gamma distribution of droplets
(r_eff 10 µm, v_eff 0.1, Hansen & Travis 1974's cloud C1) at 550 nm, and
tabulates it at every half degree (`cloudPhase.earth.json`): asymmetry
0.866, the forward diffraction spike, the flat side, the fogbow at 138°
and the glory at 180°.  Two or three Henyey-Greenstein lobes were tried
and can't hold the side fall, the fogbow and the glory at once (half or
double at 30°, 90° and 138°); the table costs one texture read per ray.
**Delta-M** (Wiscombe 1977): the diffraction peak, 44% of the scattering
within 4°, is taken as unscattered, so the march's extinction is
σ·(1 − 0.44) and the phase function the peak-less remainder, renormalised
(asymmetry 0.76).  Half of a large droplet's extinction is diffraction,
so a cloud's beam penetrates twice as far as Beer's law with the full
extinction says; the ground seen through thin cloud keeps the light
diffracted by a degree or two, a blur the march doesn't draw.  The
fixture also holds the angular shapes of the scattering orders (the
k-fold spherical convolutions, Legendre coefficients to their k-th
power), unused for now (below).

**Multiple scattering** is the delta-Eddington field of the local column
(Joseph, Wiscombe & Weinman 1976, J. Atmos. Sci. 33, 2452; Shettle &
Weinman 1970): a conservative slab under a collimated beam has, with ω = 1,
a closed-form two-stream solution, F↑ − F↓ = E(e^(−τ/μ₀) − T) and F↑ + F↓
linear in τ plus the beam's exponential (`eddingtonSlab`: T = [1 +
e^(−τ*/μ₀) + (2γ + 3g/2)μ₀(1 − e^(−τ*/μ₀))] / (2 + 2γτ*), γ = 3(1 − g)/4,
in the delta-Eddington scaled τ and g).  At each sample the march takes
the diffuse intensity I₀ + μ I₁ of that solution, at the sample's depth
into a slab of the local column's optical depth (the Sun-path depth from
the light steps projected to the vertical, and the depth to the base from
the local density), scattered toward the eye as I₀ + g μᵥ I₁
(`eddingtonSource`), with the exact single scattering of the direct beam
by the Mie table on top.  Why not Wrenninge's octaves (Wrenninge, Kulla &
Lundqvist 2013; Hillaire 2016), the usual game method: calibrated against
the two-stream slab they can't follow it over two decades of τ (the top a
third too dark where the base was 2.5× too bright, or non-conservative;
the first cut tried them, with the convolved orders as each octave's
shape).  The Eddington field is what climate models use for cloud
radiative transfer, and `cloudPhysics.test.js` integrates the march's
model over a homogeneous slab: a thick slab (τ 10-50) reflects what the
slab's own R says to within 5% from above and passes what its T says to
within 6% from below (the diffuse source scaled by 0.97,
`EDDINGTON_SOURCE_SCALE`, for the Eddington intensity's boundary excess);
a wisp (τ 0.5) is single scattering.  A stratocumulus of τ 20 reflects
0.63 under a high Sun, as observed (Stephens 1978: about 0.65), where
single scattering alone gives 0.08.  The known limits: the Eddington
approximation passes a little too much of a thick slab, the beam from a
low Sun is the vertical beam's flux solution under the slant path's
optical depth, and the column's depths are estimated from the light
steps and the local density, not integrated.

**Light.**  Per unit of the Sun's irradiance at the top of the atmosphere:
the Sun's transmittance through the air to the ray's entry into the layer
from the atmosphere's transmittance table (red at sunset, zero past the
terminator), times the single scattering and the Eddington source (the
latter per unit of the beam's flux on the slab, so times μ₀); plus the
diffuse light from outside the cloud: from above, the Ψ(h, μ_s) of the
atmosphere's multiple-scattering table ([composition.md](composition.md#multiple-scattering):
the isotropic radiance from the sky and the sunlit ground at that
height, 0.03-0.05 per steradian at a Sun 30° up) through the slab's
diffuse transmittance of the optical depth above the sample; from below,
the ground's reflection (the body's albedo, Lambertian) of what the whole
column passes (its Eddington transmittance, times the beam's flux)
through the depth below.  Under an overcast the ground is in the cloud's
shadow, not the Sun's: the first cut lit cloud bases from below with Ψ,
which holds the sunlit ground, and scaled Ψ by the drawn sky's gain over
the physical (4.5 for Earth), and a thick overcast came out sky-blue at
three times the light its transmittance allows.  The drawn sky's gain
stands for the look of the sky's radiance, not for the irradiance it
delivers.  The march writes
radiance per unit irradiance; the atmosphere pass multiplies by the
irradiance times the exposure (`uCloudExposure` = `uSkyExposure` ×
π·`DISPLAY_GAIN`, [HDR.md](../HDR.md#the-sky-in-exposure-units)), so a
cloud top is in the same units as the ground and the sky, metered with
them.

**Ground shadow.**  For a pixel whose ray reaches the ground, the cloud's
optical depth along the Sun's path up through the layer from that point
(6 coarse samples), and the ground's irradiance under it is 1 − 0.85·(1 −
T(τ)) of the clear-sky value (`groundUnderCloud`): the direct beam's share
of a clear day's light, 0.85 (Iqbal 1983), through the slab's
transmittance, with the sky's share untouched.  The shell's `SHADOW_STRENGTH`
0.6 is close to the volume's for a thick cloud (0.85 × 0.8 = 0.68), and
the two blend across the hand-off band.

## In the air

The volume renders into a target of its own (two half-float textures: the
premultiplied radiance with the transmittance in alpha; the mean distance
along the ray, premultiplied by the coverage, and the ground shadow), and
the atmosphere pass composites it under `#if CLOUDS`, compiled in only
while a volume was drawn (`ThreeUi._setCloudComposite`):

    sky = S(eye → cloud) + T(eye → cloud) · cloud + Tc · [S(whole ray) − S(eye → cloud)]
    scene · (1 − shadow) · T(whole ray) · Tc

The near part is `marchSegment` to the cloud's mean distance (4-16 steps
by its optical depth, as the ground's); the far sky is the whole ray's
less the near part's, the same integrator's, so no transmittance is
divided out.  So a cloud 2 km up seen from the ground has the air to the
cloud over it and the sky beyond it through its transmittance, where the
shell, drawn into the scene buffer with no depth, could only be hazed as
the ground 6 km under it ([composition.md, clouds](composition.md#clouds)).
Rays from an eye under the ground sphere (the Dead Sea) skip it.

**The half-size target is read depth-aware** (`cloudRead`): the march
writes where each ray ended (the scene's depth at the texel's centre, in
km; the sky at 10⁴) in the data texture's fourth channel, and the
composite takes, of the four texels round a pixel, those whose ray ended
where the pixel's does (the same ground within 10%, or the sky), with
their bilinear weights, falling back to the plain bilinear read where
none did (a one-pixel spike).  A plain bilinear read laid the texels
over a ridge onto the ridge's own pixels, a band two pixels wide of
cloud light along every silhouette, which carried the texels' temporal
noise onto the ridge (the review's "grain on the ridge line"), and the
ridge's darkness into the cloud beside it.  Cesium's terrain depth
(CESIUM.md, terrain depth) is 8 bits, dithered by a level, a few
percent of the distance, within the tolerance.

## The hand-off

The shell's far field ends between 30 km over the deck and 10 km
(`CloudShell.FAR_FIELD_FADE_M`).  With the volume ready the band is in two
halves: through the upper half the volume comes in over the whole shell
(`volumeShare`), and through the lower the shell fades out from under it
(`shellOpacity`), so where both are cloud the sky stays cloud.  Fading
both at once over the band, the first cut, composited the volume over a
half-faded shell over the sea, and the band's middle came out a quarter
darker than either end (the linear composite's mean over a cloud-covered
frame at 20 km: 0.58 against the shell's 0.84 and the volume's 0.67).
Above the band the volume is not rendered at all: no target, no GL call
(`CloudVolume.render` returns before any), and `CLOUDS` is 0 in the pass.
Below 10 km the shell is gone and the volume whole.  Without the volume
(its textures not built yet, `?clouds=off`, the LDR fallback) the shell
fades over the whole band as before.

**Both sides of the Cesium swap.**  The volume reads the scene's depth
(celestiary's sphere, or Cesium's ground sphere and terrain) and draws
over whichever is there, as the shell does; `yarn parity`'s
`earth-clouds-volume` view compares the two renders at 12 km over the
Gulf on Katrina's day (CESIUM.md, parity check).  The script builds the
noise textures at once (`CloudVolume.finish`, here, not waiting for the
worker's) rather than within the frame loop's budget.

## Cost

- **Nothing when it can't show:** above 30 km over the deck (the shell's
  far field), before the textures are built, in the LDR fallback, with
  `?clouds=off`, or with the atmosphere pass off.
- **The march at half the frame's size** by default (`?clouds=full`,
  `quarter`), at most 80 samples a ray: coarse steps on the shape alone
  through clear air, fine steps (a quarter, at most 60 m: 1.5 of a
  stratocumulus's optical depth) with the detail noise through cloud,
  and out at a transmittance of 0.005, where the ray is taken as opaque
  (the Sun's disc, 1e9 of a sunlit white, showed through the remainder).
  **The coarse step is geometric in the distance** (`coarseStep`): 40
  steps from the slab's entry to its exit, counted from 500 m ahead of
  the eye, between 80 m and 3 km, so a cloud near the eye, large on
  screen, is sampled finely and a far one, small and hazed, coarsely,
  within one budget.  The first cut's step was flat, the ray's length
  over 40: 1 km at the underside of a deck 1.7 km off on a ray that left
  the layer 40 km on, and whether the ray met the deck's wisps turned on
  the frame's jitter, the review's grain over the Sun (below).  **On
  contact the cloud's near face is found by bisection** (3 reads of the
  shape halving the coarse step behind) and the march comes on fine from
  there; the first cut backed up the whole step and re-marched it fine,
  8 to 17 samples with their light steps per contact, so a ray grazing a
  broken deck spent its budget on the wisps near the eye and never
  reached the clouds at the horizon.  **The march stays fine through
  the shape's cloud**: clear fine steps count toward going coarse again
  (6 of them) only past the contact sample and where the shape itself is
  clear, since the detail erodes the shape's outskirts and the first fine
  steps into a cloud are clear; a march that went coarse on those leapt
  over the cloud's body behind them, and the far clouds along grazing
  rays went missing (measured over the horizon band of the review's view:
  the old march's mean luma 35, the leaping one's 136, this one's 32,
  and with a budget of 240 steps 31, so the budget reaches the slab's far
  end).  **The contact counts the detail's reach** (the field's d over −0.2): the
  detail can add to the shape's edge as well as erode it, so the coarse
  march and its bisection go by the shape widened by what the detail can
  add; staying fine counts from half that (d over −0.1).  Staying fine
  through all of the widened shape ran the budget out a set depth into a
  deck near its threshold and printed contours (the hurricane's tops from
  12 km); going coarse at d ≤ 0 leapt over the far clouds' lobes.  **Through
  thin cloud the fine step stretches** to four times FINE_MAX (the last
  sample under a third of its type's extinction), so a tower's thin flanks
  don't spend the budget.  **Empty fine steps grow** by 1.5 each, up to
  the coarse step (`EMPTY_GROW`), and a grown step that lands in cloud
  finds the face by bisection on the detailed field, so faces don't band.
  A ray grazing a deck's top just under the eye stays fine through the
  widened shape where the detail leaves no cloud, and at 20 to 60 m a step
  it spent 53 to 60 of its 80 on that air and stopped 2 km into a 6 km
  ray: a clear hole with straight edges beside the eye, and the far
  clouds missing from a lower eye (Utah from 2.2 to 2.6 km, #421).  With
  them growing, those rays reach the cloud in about 40.  The loop runs
  to MAX_STEPS, which is the budget, so a ray that runs out leaves the
  loop at `i = uSteps − 1` without the budget's break: count the steps to
  see it.  Each cloud sample costs one shape read, two
  detail reads near the surface (three in the soft edge), and 6 light samples toward the Sun (one
  detailed).  The new shape's cost on a real GPU is not measured yet.  Rays that miss the layer, or hit the ground before it, cost a
  sphere test.
- **Temporal reprojection:** the march's start is jittered each frame
  into a raw target, and a resolve pass blends the previous frame's
  resolved target in, reprojected through the camera's motion in the
  body frame (by the pixel's neighbourhood's coverage-weighted cloud
  distance, the previous eye and rotation) where it lands inside the
  frame (`?clouds=notemporal` for the raw march).  **The blend's weight
  is n / (n + 1) for the frames the texel's history stands for**
  (`historyFrames`; the count rides in the resolved data texture's
  third channel): while the view is still, n grows to 128, so the
  output is the running mean of its jittered frames and converges on
  the cloud's true coverage, each frame changing it by a sample's noise
  over n; while the view changes, n is capped at 9, an exponential
  window at 0.9, which a still run re-enters from wherever it stands (a
  converged history, no pop, the noise coming back in over ten frames).
  "Still" is the march's inputs unchanged (`inputsUnchanged`): since the
  run's first frame, the eye within 2 cm in the body frame and the
  rotation within 4″, the projection, the volume's share, the map's
  version, the target's size, the atmosphere's tables; and the Sun within
  20″ **of the frame before**.  So a paused clock with the camera at rest
  is still, so is real time (the Sun drifts 15″ a second in the body
  frame, 0.75″ a frame at 20 fps; the converged history lags it by about
  1.6′), and 1024× is not.  **The Sun was first held to the run's first
  frame too**, which ended every still run at real time after a second or
  two and dropped the history to 9: the clouds' flicker with time running
  ([#344](https://github.com/celestiary/web/issues/344)).  **Nor was a
  camera low over Earth ever still while time ran** until it turned with
  the body (DESIGN.md [follow](../../../DESIGN.md#follow), `SPIN_IN_M`):
  hung on Earth's orbit, it slid over the ground at Earth's turning (460
  m/s at 7° N; 7 to 100 m a frame headless), and the history never
  passed 9.  **The first cut blended at a fixed 0.9**, whose residual is
  √((1 − w)/(1 + w)) of a frame's noise, 0.23: the clouds kept animating
  with time paused (the review's "still animating when I pause time").
  The history is accepted, while the view changes, by **variance
  clipping** (Salvi 2016; Karis 2014): clipped to the raw frame's 3×3
  neighbourhood's mean ± 1.25 σ, per channel, the distance and the
  shadow alike.  At a cloud's edge, where a ray hits the cloud for some
  jitters and misses it for others, the nine neighbours span that
  range, so the history passes and the edge converges; in a cloud's
  interior the range is tight, so a stale history (the camera moved,
  time jumped) is pulled to the frame's values within a frame or two.
  **A still view's history is not clipped:** it is valid by
  construction, and the box of one jittered frame's nine neighbours
  collapses where they all happen to miss a thin veil, a few percent of
  its texels every frame, which pulled the converged value back to that
  frame's.  What can change under a still camera, the surface a texel's
  ray ends on (Cesium's terrain tiles arriving for seconds after the
  camera stops, a silhouette crossing the texel as the camera moves),
  resets that texel's history on its own: the march writes where each
  ray ended (the data texture's fourth channel), and a texel whose end
  moved by more than 10% starts over.  **The first cut gated the
  history on distance** instead: accepted where the history's cloud
  distance agreed with the raw sample's within 10-30 %.  But the raw
  sample's distance at an edge is the cloud's for a hit and the slab's
  middle for a miss, so the gate rejected the history exactly at the
  edges, which never converged and stippled at the frame rate (the
  user's M2 at 20 fps; a still frame, converged, shows the same stipple
  frozen in the interleaved-gradient pattern).  The distance channel is
  stored premultiplied by the coverage (1 − the transmittance), so the
  blend over frames and the composite's read across an edge both give
  the coverage-weighted mean; the first cut blended the colour but not
  the distance, so a converged edge was composited at a distance that
  flipped between the cloud's and the slab's middle.
- **A spatial filter while the view changes** (RESOLVE_FRAG, the
  review's "detect and blur"): where the raw frame's 3×3 neighbourhood's
  transmittance spreads (σ over 0.08 to 0.25: a cloud's edge, a thin
  veil, jittered rays that hit and miss), and the texel's history is
  young (n under 9, fading out over the next 16 frames of a still run),
  the raw frame is taken as its 3×3 mean over the texels whose ray ended
  on the same surface, so the exponential window, which passes a tenth
  of each frame's noise, passes a third of that; a cloud's interior and
  the clear sky have no spread and are their own.  A still view
  converges without it and ends sharp; what it costs is a texel's
  softness at cloud edges while the camera moves.
- **Measured** at the review's view (472 m under a deck at sunset, the
  Sun 2° up and in frame, at 736×418, half the review's 1470×837,
  SwiftShader, consecutive frames rendered as the app would with the
  exposure frozen; the temporal standard deviation and the mean
  frame-to-frame change of the output's luma, 0-255, per pixel over 16
  frames): over the thin veil above the Sun (a disc of 0.12 of the
  frame's height, 7.6k pixels), the cloud edges (half-size texels whose
  3×3 transmittance range exceeds 0.15, 23-28k pixels) and the cloud
  pixels as a whole; and over a 600 m ridge stood 1.5 km off to the
  Sun's left (a box the probe adds to the scene, since the sandbox has
  no ion terrain), the 7 pixels round its silhouette.

  | | veil std / Δ | edges std / Δ | all cloud std / Δ | ridge std / Δ |
  |---|---|---|---|---|
  | raw march, first cut (flat 1 km step) | 8.6 / 11.6 | 5.1 / 6.8 | 0.69 / 0.91 | |
  | raw march, now | 1.3 / 2.7 | 0.72 / 1.4 | 0.21 / 0.41 | |
  | still, first cut (0.9 window), after 24 frames | 1.5 / 1.25 | 0.67 / 0.54 | 0.14 / 0.11 | |
  | still, now, after 24 frames (n = 40) | 0.07 / 0.04 | 0.41 / 0.10 | 0.06 / 0.02 | 0.05 / 0.01 |
  | still, now, after 128 frames | 0.03 / 0.01 | 0.05 / 0.01 | 0.01 / 0.00 | 0.01 / 0.00 |
  | yaw 0.02°/frame, first cut | 1.9 / 1.35 | 2.3 / 0.78 | 0.55 / 0.19 | |
  | yaw 0.02°/frame, now | 0.75 / 0.22 | 2.3 / 0.57 | 0.39 / 0.10 | 0.99 / 0.77 |
  | yaw, now, bilinear read of the target | 0.75 / 0.22 | 2.7 / 0.78 | 0.43 / 0.11 | 1.9 / 1.64 |

  The veil's frame-to-frame change over a still run, 1.1 at the first
  frame, 0.13 at 8, 0.037 at 32, 0.010 at 128: 1/n.  Under the yaw the
  standard deviation holds the edges' own motion (0.2 px a frame, 3 px
  over the 16), and the ridge's silhouette row, which the depth-aware
  read keeps sharp, moves with it; the bilinear read laid a row of the
  cloud beyond onto the ridge and a brighter row of the ridge's texel
  into the cloud (the first row beyond the silhouette 101 against 88
  two rows out; 78 depth-aware).  The crops in `screens/clouds-169/`:
  `veil-grain-{before,after}.png` the veil above the Sun at 3×,
  converged, and `veil-grain-raw-{before,after}.png` one jittered frame
  of each march; `ridge-silhouette-{bilinear,depth-aware}.png` the
  ridge's top against the cloud behind it.
- **The jitter is a blue-noise phase per pixel plus the frame's share
  of a 16-frame cycle, taken in bit-reversed order** (`cloudNoise.blueNoise`,
  a 64² void-and-cluster tile, Ulichney 1993; `JITTER_ORDER`), so every
  pixel's starts are evenly spaced over the cycle, and over any 8
  consecutive frames.  The first cut's interleaved gradient noise (Jimenez 2014)
  stepped by the frame is uneven in time (its 8 values a pixel are a
  Kronecker set with gaps of 0.2) and structured in space: where a ray
  hits a wisp smaller than the coarse step for some starts and misses
  for others, the converged value is the share that hit, quantised to
  the cycle, with the rounding decided per pixel by its phase, and the
  gradient noise printed its diagonal hatching into every thin cloud
  once the edges had converged.  Blue noise makes that rounding grain
  at the strength of one sample in sixteen, which the half-size target's
  bilinear read smooths further.  Measured as the static grain of the
  time-averaged frame (|mean − its 5×5 box blur|, 0-255) over the edge
  band it hardly moves (6.4, 6.1, 5.9: the band's real edges dominate
  it); over the thin veil under the Sun, where the true image is smooth,
  the first cut 1.23, the resolve with the gradient noise 1.07, with
  blue noise over 8 frames 0.84, and over the 16-frame cycle in
  bit-reversed order (`JITTER_ORDER`: any 8 consecutive frames evenly
  spaced, so the history's window sees a stratified set however the
  cycle falls across it) 0.63, for a temporal standard deviation of
  0.67 against 0.57 at 8 frames, the longer cycle's ripple.  The box
  passes some of the hatching's 5-pixel stripes, so the metric
  understates what the crops show.  The cost at that view (SwiftShader,
  736×418, `?perf=sync&barrier=read`, wall time with the GPU waited for,
  the mean of 16 frames, the builds timed one after the other): the
  first cut's `clouds.volume` 328 ms a frame, `atmosphere` 106, `scene`
  88; with the geometric march, the bisection, the per-texel history
  and the spatial filter `clouds.volume` 296-313, `atmosphere` 104-114,
  `scene` 83-90, within the run-to-run noise (±10%).  The composite's
  depth-aware read is two texture reads a pixel where the bilinear
  ray end agrees with the pixel's, the whole frame but the silhouettes,
  and eight there; without that early out it cost the atmosphere pass
  a quarter on SwiftShader (131 ms).
- **Measured** on SwiftShader (headless, 640×400, `?perf=sync&barrier=read`:
  wall time per pass with the GPU waited for; a CPU's emulation, so
  relative only).  Over the Gulf on Katrina's day, the mean over the
  frames each pass ran:

  | View | `clouds.volume` | `atmosphere` | `scene` | `clouds` (shell) |
  |---|---|---|---|---|
  | 6 km, oblique, half size (default) | 317 ms | 100 ms | 115 ms | 17 ms |
  | 6 km, oblique, `?clouds=quarter` | 82 ms | 120 ms | 145 ms | 21 ms |
  | 12 km, straight down, half size | 470 ms | 162 ms | 200 ms | 34 ms |
  | 60 km (shell only; the volume doesn't run) | 0 | 171 ms | 148 ms | 26 ms |

  The half-size march costs about three atmosphere passes on this
  emulation; the quarter-size one 0.7 of one, at the price of a blockier
  cloud edge.  Above the hand-off band, and with `?clouds=off`, the frame
  is unchanged from `main` within the run-to-run noise.  On a real GPU the
  half-size march of a cloud-filled frame at 1470×837 is 300k rays × up to
  80 samples × (2 3D-texture reads + 5 light samples): the expectation is
  single-digit milliseconds at half size and under 3 ms at quarter, to be
  measured on the user's M2 with the `?perf=1` overlay's `clouds.volume`
  row (#189).

## Other bodies

The renderer is parametrised by `cloudPhysics.BODY_CLOUDS`: the particles'
phase function (a fixture from `tools/clouds/miePhase.mjs`, which takes the
particle size and index), the layers' heights and extinction, the
single-scattering albedo per channel, and what seeds the coverage.  Only
Earth is enabled.  The others are recorded there with their data and
sources, and what stands in the way:

- **Venus**: the three H₂SO₄ cloud layers of Pioneer Venus (Knollenberg &
  Hunten 1980), r_eff 1.05 µm droplets of index 1.44 (Hansen & Hovenier
  1974; Mie asymmetry about 0.72), τ ≈ 29 in all, the UV absorber
  darkening the blue.  Full cover: the seed is the texture itself, which
  is the deck's top, so the hand-off is from texture to volume, with the
  UV markings as the coverage's modulation.
- **Titan**: its haze is the atmosphere pass's aerosol, refitted to
  Huygens' DISR in #218, not a cloud deck; what this renderer would draw
  are the sparse tropospheric methane clouds (10-40 km; Griffith et al.
  2005), for which there is no map.
- **Jupiter** (and the giants, #41): the ammonia-ice cloud tops near 0.7
  bar, 0.5-1 µm particles (West, Strobel & Tomasko 1986; Sromovsky & Fry
  2010), with chromophores darkening the blue; the texture is the cloud
  top, so the seed is the colour map as the deck's top, on the parametric
  renderer #41 builds.

Each needs its Mie fixture (the tool takes the size, variance and index),
its layers, and a hand-off from its surface texture, which draws the
cloud top already, to the volume, which #41's parametric giants will
define.

## Follow-ups

- **Heights from data:** GIBS's cloud-top height and brightness
  temperature products would set the layer's top per texel, and tell
  cirrus from stratus; today the map's thickness picks the convective
  share.  Cirrus (ice, τ of a few tenths at 8-11 km) is the next layer.
- **What remains in motion:** the resolve's clip bounds ghosting to the
  neighbourhood's range, and the spatial filter softens cloud edges by a
  texel while the view moves; a fast camera's parallax at a near cloud's
  edge is where to look.  A still view could skip the march once its
  accumulation is at the cap (the pass's whole cost while idle), if the
  scene's depth were known not to have changed (Cesium's tiles arrive
  for seconds after the camera stops).
- **The Eddington field's limits** (above): a low Sun's slant through the
  slab, and the column's depths integrated rather than estimated.  The
  scattering orders' shapes in the fixture could carry the angular
  distribution of the first few orders (a backlit cumulus's silver
  lining), which the Eddington field has isotropic plus a tilt.
- **The forward peak** the delta-M removed: the aureole round the Sun
  through thin cloud, as composition.md draws Mars's dust's.
- **Shadows on the shell's side** of the band and the shell's 6 km height
  against the volume's 0.8-2.4 km: a shift of the ground shadow's offset
  across the hand-off at a low Sun.
