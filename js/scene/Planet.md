# Planet shader extensions

`Planet.nearShape` builds the visible planet surface from a cached
`MeshPhysicalMaterial` and patches its fragment shader via
`onBeforeCompile` for two body-specific effects.  Both are JSON-gated in
the body descriptor.

## texture_dir — per-body asset subdirectory

Optional string under `/textures/`.  When set, all the body's texture
loads (`Material.cacheMaterial`, `pathTexture(body_terrain)`,
`pathTexture(body_hydro)`, `pathTexture(body_night)`, clouds atmos
texture) prepend the prefix.  Keeps a body's many maps organized:

```json
"texture_dir": "earth/"
```

→ resolves to `/textures/earth/earth_terrain.jpg`, etc.  Bodies without
`texture_dir` keep loading from `/textures/<file>.jpg` as before.

## texture_hydrosphere — ocean roughness map

Existing surface mod (predates the night-lights feature): replaces the
`<roughnessmap_fragment>` chunk to invert the hydrosphere alpha map so
oceans render as smooth (low roughness, mirror-like reflection) and land
as rough (high roughness, diffuse).  Inherited unchanged.

## texture_night — emissive city lights on the night side

Loads `<body>_night.jpg` (NASA Black Marble or equivalent equirectangular
night-lights texture, typically public domain) and adds emissive
contribution where the surface faces away from the sun.

```json
"texture_night": true
```

### Where to get the texture

NASA Earth Observatory's Black Marble is the canonical source — public
domain, multiple resolutions: https://earthobservatory.nasa.gov/features/NightLights

Drop the file at `/textures/<body>/<body>_night.jpg` (when `texture_dir`
is set) or `/textures/<body>_night.jpg` (otherwise).  Missing file
degrades silently — texture loader logs a warning and the night side just
stays dark.

**Earth's `earth/earth_night.jpg`** (3600×1800, equirectangular, −180° at
the left edge) is NASA's VIIRS Black Marble 2016 composite (Suomi NPP, NASA
Earth Observatory, public domain), the product NASA GIBS serves as the
`VIIRS_Black_Marble` WMTS layer, which is the source of Cesium's Earth's
lights ([CESIUM.md, night lights](../../CESIUM.md#night-lights)).  Checked
against GIBS's own tiles (#93): at level 4, over six tiles from the
Americas to Asia, the two agree in mean colour to within 4% per channel (the
dark Pacific tile's red, 6.0 against 7.0, is the worst: 1 level), in the
99th percentile of brightness to within 8%, and correlate 0.94-0.98 per pixel (the rest is the texture's 11 km pixels against a
tile's 2.4 km).  So the texture stays: nothing was baked, no new data, and
the two sides of the Cesium swap show the same data.  GIBS's other layer,
`VIIRS_CityLights_2012`, is the older composite in another stretch (a
European tile's median brightness 1.6× this one's), so it wouldn't match.

If it is ever rebuilt at a higher resolution from GIBS, say for celestiary's
own Earth seen from low down (Cesium's side has the 600 m tiles; the
texture's pixel is 11 km): fetch
`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{row}/{col}.png`
at level 5 (32×32 tiles of 256 px: 8192 px of Web Mercator, ±85.05°),
resample each output row to its latitude (the Mercator row `(1 − asinh(tan
lat) / π) / 2`) into 8192×4096 equirectangular, repeating the edge rows to
the poles, and save as JPEG.  That is over the 1 MB line, so under
`public/large/` in Git LFS and loaded with `dataUrl()` ([DESIGN.md data
policy](../../DESIGN.md#data-policy)), and 4× the texture memory of this one.

### Brightness: what the texture's values are

The tiles and the texture are the Black Marble as a picture (8-bit, stretched,
the land's faint floor of moonlit snow and airglow lifted into blue), not the
calibrated radiance (nW/cm²/sr) of the VIIRS day-night band, which these
products don't carry, so the values can't be converted to physical units: a
texel is a display value in 0-1, and the radiance for a full white texel is
a scale calibrated by eye, `NIGHT_LIGHT_RADIANCE` in `exposure.js`: 3e-5 of
a sunlit white (1 cd/m², a city core seen from above, against ~3e4 cd/m² for
the white), so 4.5e-5 of the buffer at the keyed exposure, invisible beside
a day side, and under the night side's metered gain (up to 4e6) the cities
bright and the unlit ocean a dark blue.  The texel is decoded from sRGB, as
the picture it is (`SRGBColorSpace`; HDR.md, [colour
spaces](HDR.md#colour-spaces)), so the scale is the radiance of the
brightest cities, whose full white decodes to 1 as it was stored, and a
dimmer texel is its linear share of that: a suburb stored at 0.3 is 0.073
of a core, where it was 0.3, a rural glow at 0.1 is 0.010.  That is the
direction the real range goes (the day-night band's radiance falls two to
three decades from a city's core to its countryside, where the picture's
stretch compresses it into one), so `NIGHT_LIGHT_RADIANCE` keeps its
calibration at the cores and was not changed; the faint land's floor of
moonlit snow and airglow goes from 0.16-0.31 of the scale (Greenland's 42,
48, 80 of 255) to 0.02-0.08.  Not re-checked by eye since: at night's gain
the cities are as bright as they were, their outskirts and the floor
darker.

Both sides of the Cesium swap use the scale, the decode and the form.  Celestiary's
surface shader adds `texel × smoothstep(−0.05, 0.05, −N·L) × radiance`
before the exposure multiply; Cesium's Earth adds the GIBS texel by the same
band, the same radiance and the renderer's exposure, in a pass of its own
(`CesiumLayers._drawNightLights`).  Over Europe at night from 4,000 km the
two renders agreed to 0.4% in the median pixel (R, G and B alike 1.00) and
within 3% in the mean (`earth-night-europe`), with both sides reading the
texel as stored; both decode it now, the same way, which parity has yet
to re-measure (CESIUM.md, [colour](../../CESIUM.md#colour-the-imagery-decoded)).

### City light per cell

The homepage's tour flies over the night side with the most city light near
local midnight (DESIGN.md [the tour](../../DESIGN.md#the-tour),
`nightSide.js`), and takes that light from this texture: `nightLights.json`,
a 72 × 36 table of 5° cells (rows from 90° N, columns from 180° W), built by
`tools/home/nightLights.py` (Pillow and NumPy; `tools/home/nightLights.py >
js/scene/nightLights.json` from the repository root; 6 KB).

- **A texel's city light** is its red over the picture's floor:
  `max(0, R − 0.6 B − 8/255)` in stored values.  The floor (the land's
  moonlit snow, desert and airglow, lifted into blue) is bluish, Greenland
  42, 48, 80 and the Sahara 37, 34, 63 of 255, and comes to 0; city light is
  warm (New York's 158, 145, 123) and keeps most of its red.  So the Sahara
  and the ice caps, bright in the picture, count for nothing, and the
  table's ocean is 0.
- **A cell's value** is the sum over its texels, each by its area (cos lat),
  so it is the cell's light, not its brightness; scaled so the brightest
  cell is 1000.  The brightest cells: the Ganges plain (27.5° N 77.5° E),
  Bengal, the southeastern United States, the cities and oil fields at the
  head of the Gulf, the North
  China plain.  Summed down each 5° column, the Pacific from 155° E to
  130° W is nearly dark (Hawaii a few units), which is why the tour's
  fallback exists.
- It is the texture's picture brightness in stored values, not radiance
  (above), and stays so now that the surface decodes the texture: it ranks
  places, which is all the tour asks of it, and its floor test is the
  picture's.  Summed in decoded values the bright cores would weigh more
  against their outskirts; rebuild it so if the tour should follow the
  lights' radiance.  Rebuild it if the texture changes.

### Shader injection

Two `onBeforeCompile` patches, chained via `shaderMods` so multiple mods
(hydrosphere + night) coexist on one material:

1. After `<common>` — declare uniforms `uNightMap` (sampler) and
   `uSunDirection` (vec3, view space).
2. Before `<tonemapping_fragment>` — sample the night map at `vMapUv`,
   compute `nightFactor = smoothstep(-0.05, 0.05, -dot(normalize(vNormal), uSunDirection))`
   (0 fully day → 1 fully night, soft 6° band around the terminator), and
   add `nightLight * nightFactor * RADIANCE` to `gl_FragColor.rgb`
   *before* tonemapping so city lights pass through the same exposure and
   tonemap chain as the rest of the surface.  `RADIANCE` is
   `NIGHT_LIGHT_RADIANCE` (`exposure.js`, 3e-5, the texture's full white as 1 cd/m²
   against a sunlit white's 3e4) times a sunlit white's radiance in three's
   units, so the lights are in exposure units like the lit surface
   ([HDR.md](HDR.md#metered-exposure)): beside a sunlit day side they are
   black, as a camera at the terminator sees them, and on the night side
   alone the metered exposure brings them to 0.6 at most.  They were a
   fixed display value (`1.5 / toneMappingExposure`), which the meter
   read as a luminance falling with its own gain, and ran away on.

Earlier versions tried `<output_fragment>` — that chunk was renamed
`<opaque_fragment>` in Three.js r155+, so the string-replace silently
failed.  `<tonemapping_fragment>` is stable across versions.

Cesium's Earth adds the same light in a pass of its own ([CESIUM.md, night
lights](../../CESIUM.md#night-lights)).

### Per-frame sun direction

`surface.onBeforeRender` recomputes `uSunDirection` each frame: sun lives
at world origin (worldGroup centre), so the direction from the planet to
the sun is `−planetWorldPos.normalize()`, then `.transformDirection`
into the camera's view matrix to match `vNormal` (which Three.js writes
in view space).

## Clouds

Earth's clouds are a layer of their own (#88), not baked into the surface:
the Blue Marble on both sides of the Cesium swap is cloud-free, so one cloud
shell is drawn over whichever surface is there.  `earth/index.json` turns it on
(`"clouds": "gibs"`); the code is `js/scene/clouds/`.  **The `I` key**
(Celestia's `i`) and the *Clouds* switch in Earth's atmosphere section turn
them off and on (`Scene.toggleClouds`, the `i` setting, `s=i` in a link for
off): the shell's own per-frame `visible` reads it, and the volumetric
clouds follow the shell.  For a night under the dome (rubin/Rubin.md), or
any ground view the day's weather hides.

### Source: NASA GIBS's daily true colour

The simulation date's **Corrected Reflectance (true colour)** mosaic from
NASA GIBS (Global Imagery Browse Services), WMTS in plate carrée (EPSG:4326,
`best`), the `250m` matrix set at **level 2**: 5 × 3 tiles of 512 px (the
last row half past the south pole), a 2560 × 1280 map, about 16 km a pixel
at the equator, about 1.2 MB of JPEG a day.  Fetched from
`gibs.earthdata.nasa.gov`, which sends CORS headers; no key.  NASA imagery,
public domain; GIBS asks to be acknowledged ("imagery provided by services
from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth
Science Data and Information System (ESDIS)"), which the credits footer
gives while a GIBS day is drawn with Earth 10 px or more in radius on screen
(`CloudMap.fromGibs`, `CloudShell.js` `cloudsCredited`, `gibs.js`; on
arrival, then fading: [CESIUM.md, credits](../../CESIUM.md#credits-policy)).

The layer, by date (`cloudSource.js`, `cloudSource`; start dates from
GIBS's GetCapabilities, 2026-10; Suomi NPP's end from it, 2026-12):

| Date | Primary | Fills its gaps |
|---|---|---|
| from 2026-11-03 | `VIIRS_NOAA20_CorrectedReflectance_TrueColor` | `MODIS_Aqua_…` |
| 2018-01-05 to 2026-11-02 | `VIIRS_NOAA20_CorrectedReflectance_TrueColor` | `VIIRS_SNPP_…` |
| 2015-11-24 to 2018-01-04 | `VIIRS_SNPP_CorrectedReflectance_TrueColor` | `MODIS_Aqua_…` |
| 2002-07-03 to 2015-11-23 | `MODIS_Aqua_CorrectedReflectance_TrueColor` | `MODIS_Terra_…` |
| 2000-02-24 to 2002-07-02 | `MODIS_Terra_CorrectedReflectance_TrueColor` | |
| the present (the last ~27 h) | the latest complete UTC day's, as above | |
| a day whose mosaic is unfinished | the latest complete day of the two before it ([below](#whole-days-only-complete-ones)) | |
| before 2000-02-24, or the future | the bundled texture (below) | |

A day's mosaic is one UTC day of the satellite's swaths, each place seen once
at its local overpass time (13:30 for Aqua and the VIIRS, 10:30 for Terra).
So the clouds don't move with the simulation's time of day: they are that
day's early-afternoon clouds everywhere.  VIIRS's swaths overlap, so its
gaps are polar night; MODIS's leave wedges between swaths at the equator,
which the second satellite's cross.  GIBS answers 404 for a day missing from
a layer (there are a few in each), and the secondary covers it.  That 404
has no `Access-Control-Allow-Origin`, so the page sees a network error and
the console a CORS error, harmless but noisy.  A layer that has ended takes
a `to` date, so it isn't asked for at all: Suomi NPP's GIBS layer stops at
2026-11-02 (its last range in GetCapabilities, read 2026-12-01), and after
that every tile asked of it showed as a CORS error in production.

**Why true colour.**  It is what NASA's photographs of Earth show (thin
cloud translucent, thick cloud white), from the same instruments as the
Blue Marble under it, at the map's full resolution, in a JPEG that needs no
colour table.  The alternatives on GIBS:

- Cloud fraction (`MODIS_*_Cloud_Fraction_Day`) and the cloud mask: a
  fraction of a 5 km cell, not an appearance (thin cirrus counts as fully
  cloudy), in a colour-mapped PNG to decode.
- Cloud-top temperature, height or pressure, and the infrared brightness
  temperature (`MODIS_*_Brightness_Temp_Band31_*`): day and night, but warm,
  low cloud reads as ground; colour-mapped.  Worth having for the night
  side, and for #169's cloud heights.
- The geostationary infrared (`GOES-East_ABI_Band13_Clean_Infrared`,
  `Himawari_AHI_…`): near real time, but each only its own disc, and only
  for recent years.
- Monthly fields (`MERRA2_ISCCP_Cloud_Albedo_Monthly`, from 1980): smooth
  50 km means, which look like haze, not clouds.

### From a picture to coverage: unmixing over the Blue Marble

Each pixel of the mosaic is taken as a white cloud of coverage `c` over the
known ground `G`, the month's Blue Marble (stored values, 0-1), scaled to the
map: `O = c·W + (1 − c)·G`, with `W` = `CLOUD_WHITE` 0.92 (a thick cloud top
in the mosaics, just short of saturating).  Each channel gives `c = (O − G) /
(W − G)` (its denominator floored at 0.05, for snow and ice); the least of the
three is taken, as a cloud brightens all three, and a shift in one (smoke,
greener vegetation than 2004's, a different stretch) isn't cloud.  Then 0.15
to 0.85 is stretched to 0-1 (`COVERAGE_CLEAR`, `COVERAGE_FULL`): over a MODIS
Aqua day (2005-08-28) and a VIIRS NOAA-20 day (2025-04-12), against the
month's Blue Marble, clear ocean unmixes to 0.05-0.15 (the mosaics' ocean is
hazier than the Blue Marble's), clear land to about 0, and thick cloud to
0.9-1.0.

**The unmixing is a classification, in the pictures' stored values**, and
stays there while the surfaces are lit in linear light (HDR.md, [colour
spaces](HDR.md#colour-spaces)): it decides where cloud is and how much, and
its thresholds were read off real days in stored values.  What is drawn is
linear: the cloud shell lights a cloud top at `CLOUD_ALBEDO`, `CLOUD_WHITE`
decoded, 0.83 (thick cloud tops measure 0.8-0.9), over the decoded ground.
So a fully covered pixel shows the mosaic's thick cloud, and clear ground
the Blue Marble, in the light they were photographed in.  Partial cover,
`c × the lit cloud + (1 − c) × the lit ground` in linear light, is brighter
than the mosaic's pixel decoded (light mixes linearly, the stored values
don't), so thin cloud shows a little brighter than in the picture; the
physically right unmix is in linear light, `c = (dec(O) − dec(G)) /
(dec(W) − dec(G))`, which gives thin cloud less cover and would need
`COVERAGE_CLEAR` and `COVERAGE_FULL` read again off the same two days (not
done).  When the shell was lit at `CLOUD_WHITE` over the stored ground,
cloud over ground gave back the mosaic exactly, in stored values.

- **No data** is black (every channel 3 or under, of 255), and so are the
  two pixels round it (JPEG darkens a gap's edges, which would unmix as
  clear).  It is filled from the secondary layer's tile, fetched when more
  than 0.2% of the tile is unseen; then, where the gap is under 96 px wide
  (MODIS's wedges where Aqua's and Terra's cross), from the coverage either
  side along the row, smoothed down the column; and what's left (polar
  night) from the bundled texture.  Polar night is dark, so there the fill
  shows only in the night lights it dims.
- **A tile neither layer can serve** (the network, or a day missing from
  both) keeps the bundled texture's coverage, and makes its day
  incomplete (below).  Each tile is tried twice, each try given 30 s.
- **Known flaws.**  Sun glint over the ocean, grey streaks along the
  swaths' centres, unmixes as thin cloud (0.2-0.5).  Snow and sea ice that
  differ from 2004's unmix as cloud, and snow under cloud is hard to see
  through (the floor of 0.05).  Neither has a simple fix without the
  viewing geometry or a snow mask.
- **The antimeridian** (#251) is faded into the day before, below
  ([The antimeridian's cut](#the-antimeridians-cut)); what that leaves is
  listed there.

**The bundled texture**, `earth/earth_atmos.jpg` (2048 × 1024, greyscale; its
source wasn't recorded), stands in where there is no daily mosaic.  It is an
infrared cloud picture: cold, high cloud white, and the warm ground grey
(0.29-0.36 over Australia), so 0.37 to 0.65 is stretched to 0-1
(`BUNDLED_CLEAR`, `BUNDLED_FULL`).  Its mean coverage between 60° N and S
is then 0.26, against about 0.46 for a daily mosaic: the picture misses
low, warm cloud, so the fallback is the less cloudy.

It is 1.4 MB, so it is fetched when it is needed and not before (#260).
For a date with no daily mosaic it is the map, and loads as soon as the date
has settled.  For a day with a mosaic it only fills what the satellites
didn't see, so the day is built first, from its tiles, and the texture is
asked for after them, if any pixel is still unseen (`buildDay`'s `bundled`
is a function it calls at most once; a day it gives up on, as incomplete,
never asks).  A day with every pixel seen never loads it, and the antimeridian's
strip (below) never does.  Before this it was fetched ahead of the first tile,
every time, and held the day's first request back by its download.

Which copy.  What a complete day leaves unseen is the polar night: 15% of
the map on 2026-10-14, 482,139 of 3,276,800 pixels, north of 72.8° N and south of 78.5° S (and none between 50° N and S), so
nearly every day needs some fill, and the fill is dark ground where the
picture's detail doesn't show.  So the fill is a small copy,
`earth/earth_atmos_fill.jpg` (1024 × 512, 128 KB, the same picture
resampled), used when no more than 0.2% of the map between 50° N and S is
unseen (`POLAR_FILL_DEG`, `POLAR_FILL_SHARE`; the band the satellites see in
daylight in every season, which complete days leave 0-0.08% unseen).
Anything more in that band is a gap in daylight, a tile no layer served or
MODIS's wedges at the equator, and gets the full texture, as before; so does
a day when the full texture is in already (a date with no mosaic was shown
first).  The copy differs from the original by 2.2 of 255 on average in the
coverage poleward of 70° (4.5 over the globe), and the pixels it fills are
the ones in the dark.  Rebuilt by `tools/clouds/bundledFill.py` (Pillow,
Lanczos to 1024 × 512, progressive JPEG at quality 85; the script's header
has the other sizes tried: 1536 × 768 is 257 KB, 512 × 256 is 38 KB).  If the fetch fails, the unseen pixels are left clear (with a
warning), not the whole map.

**Loading** (`CloudMap.js`) never holds up a frame.  The map is a one-byte
`DataTexture` (2560 × 1280, mipmapped), empty at first; once the simulation
date has been the same for a second (a permalink sets the clock just after
start-up; a clock running at days a second passes dates by), its tiles are
fetched four at a time, decoded (`createImageBitmap`, a canvas) and unmixed
on the main thread (a few ms a tile) into a map off screen, which replaces
the shown one, in one upload, once it's whole and complete (below); then the
day before's westernmost tiles are fetched and the antimeridian's cut faded
into them (a second upload, of that edge only).  A load for a date no longer
wanted stops between tiles.  The month's Blue Marble is the surface's own
download, shared (`sharedImage.js`, [below](#one-fetch-of-the-months-blue-marble)),
decoded here to the map's pixels; the bundled texture is fetched only when a
day needs it (above).  Tests have no DOM, so `CloudMap` loads there only
with stand-ins for the browser (`CloudMap.test.js`, which counts the
requests); `cloudDay.js` builds days from an injected fetch, and is tested
with synthetic tiles.

### Whole days, only complete ones

A day's map is 15 tiles, and a tile that differs from its neighbour draws a
hard step at their edge, along a meridian (−180°, −108°, −36°, 36°, 108°) or
a parallel (18° N, 54° S).  The seam at −36° in the mid-Atlantic (#243) was
one, on the tour's Earth and the homepage's card on the present's date:

- **A tile not in yet.**  The map was shown as each tile arrived, so for a
  few seconds (on SwiftShader, tens) a region had the day's clouds and the
  next none.  Measured across −36° from 3.4 Earth radii, with the tile east
  of it held back: a step of 51 (of 255, in the frame's brightness) against
  a median of 6.7 across the other meridians in view, 7.6 times.
- **A tile neither layer could serve** was left with no clouds: the same
  step, for good.
- **An unfinished day.**  GIBS builds a day's tiles as the swaths are
  processed, each at its own time, so for hours, and with processing gaps
  for days (2026-10-12's on the 13th), neighbours disagree at their edge
  (one has a region's swaths, the next doesn't yet) and whole regions are
  black.  What neither layer saw took the bundled texture, another day's
  infrared clouds, so each gap's edge was a seam.  On 2026-10-13, 22:00 UTC,
  2026-10-12 was 32% unseen between 50° N and S, 2026-10-13 35%; complete
  days are 0-0.08% (VIIRS 2025-12-21 to 2026-10-11, MODIS 2010-03-15).
  The 27 hours cloudSource gives a day before it's the present's don't
  make it complete.

So (`cloudDay.js`) a day is built off screen and shown whole, once every tile
is in, and only if it's complete: what neither layer saw between 50° N and S
(`COMPLETE_BAND_DEG`; at 60° the winter's low Sun leaves 3-6% unseen on
complete days) is at most 1% of it (`INCOMPLETE_SHARE`).  A build stops as
soon as it's past that.  An incomplete day gives way to the day before, up
to two days back (`DAYS_BACK`), each with its own layers and month's Blue
Marble; if none is complete (the network, an outage), the wanted day is
shown, gaps and all, with one warning.  The status says which day is shown
(`date`) and which was wanted (`wanted`).  Until the day's map is ready the
shell keeps the last one (none, at first).

A day before the one wanted is a day's clouds off, but whole; for the
present, which already shows the day before, it's two.

### The antimeridian's cut

A day's mosaic is cut at ±180°, and its two sides were seen a day apart:
the map's east edge (just short of 180° E) early in the UTC day, its west
edge (just past 180° W) at its end, so the clouds don't meet (#251).  The
day before's west edge is the one that matches the day's east edge (NOAA-20,
2026-10-11 against the 10th: a correlation of 0.75-0.76 down the edge,
against 0.08-0.41 for the day's own), and the day after's east edge its
west.  Measured the way the seam at −36° was, from 3.4 Earth radii over
10° S 180° (the step is the mean |frame brightness difference| 0.3° either
side of a meridian over 40° S-15° N, against the median over the meridians in
view), the cut stepped 2.7-3.8 times the median on nine days from 2010 to
2026, and was the largest step in the view on every one (1.4-2.0 times the
next).  With the cloud shell hidden it is gone (0.5 against 0.6), so the
map is what draws it.  On the map itself, between 50° N and S, the coverage
stepped 3.3-5.0 times the typical column (offline, over the snapshot).

**The fix** (`cloudDay.js`, `fadeSeam`): the day's westernmost 20°
(`SEAM_FADE_DEG`, 142 of the map's 2560 columns) fade into the day before's
clouds: `map ← map + w · (before − map)`, with `w` the day before's weight,
1 at the cut and falling in a straight line to 0 at the far edge
(`seamWeight`).  So the clouds meet across the cut, the day before's west
edge against the day's east edge, seen at the same time, and the day's own
clouds are back by 20° east of it.  The cut becomes a gradual change of the
clouds' age, 24 hours over 20°, as the mosaic has everywhere else.

- **Only that column of tiles.**  The day before's westernmost column,
  3 of its 15 tiles, with its own layers and its own month's Blue Marble
  (so the first day of a month, or a year, takes the last of the one
  before: `previousDate`), unmixed as any tile.  Nothing else of that day
  is fetched.
- **Whole, complete, or not at all.**  The column is judged as a day is: if
  more than 1% of it between 50° N and S is unseen (swaths not in, a tile
  neither layer serves) it isn't used, and the cut stays as it was (state
  `incomplete`).  Within it, a pixel the day before didn't see (polar night)
  keeps the day's own, so a gap doesn't draw a new edge.  A day before the
  satellites has no day before (`none`); a ground that fails to load leaves
  the cut (`failed`).
- **After the day, not with it.**  The day is shown as soon as its own 15
  tiles are in, in one upload as before (#243), so the extra 3 tiles never
  delay the first map: on SwiftShader the map was ready at about the same
  time with and without the fade, and the fade followed 8-21 s later.  Then the
  strip's 20° changes in a second upload, from the cut to its blend.  Building
  both together would hold the first map back by the column's share of the
  tiles (a fifth), for a change in one corner of the map.  `status.seam` says
  which: `{date, state}`, building, blended, incomplete, failed or none.
  `yarn parity` waits for it.
- **Why the day before, west of the cut.**  The day before always exists
  (the day after doesn't, for the present, which is the latest complete day),
  and its edge is the same age as the day's east edge.  The other choice, the
  day after's east edge faded into the day's east 20°, measured the same on
  the map (1.00-1.35 times the typical column, against 0.99-1.29) and needs
  the day after complete too.  Which side is older doesn't decide it: the
  east edge is early in the day and the west late, so the fade shows
  clouds a day older than the day's own over the west 20° (this) or a day
  newer over the east 20° (the other).
- **Why 20°.**  The step at the cut doesn't depend on the width (10°, 20°,
  30° and 40° all measured within 0.03 of each other there: the weight is 1
  at the cut); the width is how much of the map is a mix of two days, and
  how fast the clouds' age changes across it.  A mix of clouds a day apart
  is double-imaged where they moved more than their size.  Over three days,
  the largest step in the 3° means about the cut's meridians (the
  large-scale change, not the pixels') was the same at 10°, 20° and 30°
  within a few levels of 255, and larger at 5° on one day and at 40° on
  another; 40° also doubles the area of ghosts.  20° is the middle, and
  #251's.
- **Linear, not smooth.**  A smoothstep gave the same step at the cut to
  within 0.01 on three days, and a straight line is simpler to state.

**Measured**, the same nine dates and views (tiles served from a snapshot,
so before and after see the same data; the tables are in the PR).  In the
view, the cut after steps 1.0-2.3 times the median (2.7-3.8 before) and is no
longer an outlier: no more than 1.07 times the largest other step in the
view (1.4-2.0 times it before), and under the 95th percentile of the
unblended meridians on six of nine days.  The fade lowers the median it's
measured against (the blended meridians step less), so the median is the
harshest reference: next to its own neighbours within 6° the cut is 0.8-2.0
times (before 2.0-2.6).  On the map itself the step at the cut is 0.99-1.29
times the typical column on eight of nine days (1.83 on 2010-03-15, below).
Every tile edge is unchanged, since the fade reaches only 20° from the cut:
the one at −36° steps 0.85, 0.84 and 1.25 times the median in the view on
three days, before and after.

**What's left.**

- The two sides of the cut are, presumably, two swaths of different
  orbits, so it still steps as the mosaic's other large steps do (1.0-2.3
  times the view's median; those at 156° and 174° on 2026-10-11 are as
  large), more where the weather moves quickly.
- Within the 20° the clouds are a mix of two days: soft, with ghosts of
  features that moved.  Only the 20° west of the cut.
- On a MODIS-only day (before late 2015) a wedge between swaths at the
  equator can reach the cut; neither side's gap is filled across it, so
  those rows take the bundled coverage (2010-03-15: 10° N-0°, a step of
  170 of 255 there).  VIIRS days have none.
- The strip's second upload is a pop, if it's in view as it lands: it
  changes only the 20° and only once.

**Recipe** (the measurements, to rebuild them):

1. Snapshot the GIBS tiles once: for each date, the day's 15 and the day
   before's and after's columns 0 and 4, from its two layers
   (`dailySource`), at `…/250m/2/<row>/<col>.jpeg`; and serve them to the
   page with `page.route`, so before and after see the same data.
2. The map step, offline: build the day and the day before's column with
   `buildDay` (`columns: [0]`, or `buildSeam`), `blendSeam` it, and divide
   the mean |Δ| across the cut over 50° N-50° S by the median of that
   between other adjacent column pairs (not the tile edges, not the fade).
3. The view step, in the app: the camera 3.4 radii over 10° S 180°, the sim
   time 01:00 UTC on the date (the cut is lit), the Cesium layers off,
   labels and orbit lines hidden; read the frame as in the −36° runs; step
   against the median over meridians 125°-235° at 0.5°, and against the
   largest other and the local ones.

### Drawing: one shell over both sides of the swap

A sphere 6 km over the ground sphere (`CLOUD_HEIGHT_M`), a child of the
rotating planet node, outside the surface group (which a Cesium layer
hides), on its own layer (`CLOUD_LAYER`).  ThreeUi draws that layer into the
scene buffer after the Cesium composite and before the atmosphere pass
(`ThreeUi._drawClouds`), so:

- **One renderer, nothing to match.**  The same shell covers celestiary's
  surface and Cesium's globe (and the crossfade between them): `yarn
  parity`'s cloudy view reads the same on both (CESIUM.md).
- **Lit in exposure units.**  A white cloud's radiance in three's units,
  `CLOUD_WHITE × E / π × max(N·L, 0)` (E the Sun's irradiance at Earth,
  `irradianceAt`), through three's tone-mapping chunk: the scene pass's
  exposure in the HDR buffer, PBR Neutral in the LDR fallback.  So a sunlit
  cloud is 0.92 × 1.5 at the keyed exposure, as a surface of that albedo
  is, and the terminator is Lambert's, as the ground's.
- **Inside the atmosphere.**  The shell writes no depth: the atmosphere pass
  reads the ground's behind it and hazes the cloud as the ground 6 km under
  it, which from orbit is the same haze.
- **Over the night lights.**  Both sides' lights are in the buffer by then
  (celestiary's surface shader, Cesium's lights pass), and a cloud of
  coverage `c` passes `1 − c` of them: an unlit cloud is a dark patch over
  the cities.
- **Shadows.**  Per pixel, the ground behind the cloud along the view ray,
  and the cloud between that ground and the Sun; that coverage (at a coarser
  mip), times `SHADOW_STRENGTH` 0.6 (the direct beam, less the sky's light),
  darkens the ground.  From high up the shadow sits under its cloud; near the
  terminator it falls tens of km off (6 km / tan of the Sun's elevation).
- **Premultiplied-over, coverage alpha.**  Colour × coverage over the
  buffer, one minus the alpha passing what's under it: `1 − (1 − c)(1 − s)`,
  the cloud's coverage and its shadow's.  The alpha is coverage, as
  portal's alpha contract has it.
- **The far field only.**  Its texels are 16 km, a blur from close up, so the
  shell fades out as the camera comes down to the deck: fully drawn 24 km
  over it (30 km up), gone 4 km over it (10 km up), smoothstep between
  (`FAR_FIELD_FADE_M`, `farFieldOpacity`), and never drawn from below it.
  Across that band the volumetric clouds (#169, `CloudVolume.js`;
  [atmos/clouds.md](atmos/clouds.md)) take over, seeded from this map:
  the map's coverage thresholds an equalised 3D noise, so a texel's
  coverage is the share of its sky the volume clouds over, as the shell
  drew it.  The shell holds whole until the volume's noise textures are
  built, then fades as before (`shellOpacity`), and the volume's share is
  its complement (`volumeShare`).

### Fading in

The day's map is built from 15 GIBS tiles, a second after the date has
settled, and the shell is built only once Earth is first near or targeted
(`Planet.newCloudShell`, from `buildNear`), so on a first visit the map
comes in long after the planet is on screen: headless (SwiftShader, no
ion), flown to the dated Earth view from the Sun's, the map was in 21 s
after the surface, and the disc's mean brightness went from 59.5 to 109.2
(of 255) in one frame.  The maintainer saw it as the clouds popping in at
a random time after arriving.

So the first map fades in (`CloudMap.gain`): from 0 to 1 over
`CLOUD_FADE_IN_MS` (1.2 s), the smoothstep the star tiles fade in by
(`PointPopulation` `fadeGain`), from the first frame the shell is drawn
with it (`CloudMap.drawn`, from the shell's `preAnimCb` while the surface
under it is ready: a map in before the surface doesn't spend its fade
unseen).  The shell's opacity, so its coverage and its shadow, and the
volumetric clouds' share (`CloudVolume.share`) are multiplied by it, so a
cloud comes in from transparent, premultiplied, as the coverage does.  A
map first drawn before the scene is on screen (the first load, under its
reveal: `Scene.revealed`, set when the reveal begins) is whole at once, as
the reveal's own fade brings it in with the planet.  Headless, on the same
arrival on a 100 ms virtual clock: the clouds' share of the disc's
brightness (the frame less the frame without the shell) 0, 1.2, 4.4, 9.3,
15.2, 21.6, 28.0, 33.9, 39.2, 43.6, 46.8, 48.9, 49.7 over 1.2 s, then
steady.  Cesium's Earth has no clouds of its own (the shell covers both
sides), so nothing else pops.

A later day's map (the date changed by a dated link, or the clock across
midnight) still replaces the shown one whole: a crossfade needs a second
coverage texture (3.3 MB, 4.4 with mips) and a mix in both shaders, and is
a follow-up.  The volumetric clouds also come in by their own readiness
(`CloudVolume.readiness`, over `READY_FADE_MS`), once their noise is built.

Cost: a sphere of 256 × 128 segments and one more scene traversal a frame
for the layer (as the label overlay's), the coverage texture's 3.3 MB (4.4
with mips), and per pixel two texture reads and two ray-sphere solves.

## Sea ice

The Blue Marble is a land product: its ocean is the same dark blue in every
month, so Earth breathing showed the land's snow come and go and no sea ice
(read from `blue-marble/2004-MM.jpg`, the Beaufort Sea, Hudson Bay and the
Weddell Sea are `[2, 5, 20]` in March and September alike).  The day's sea
ice is a layer of its own, the cryosphere's first (#380, #381;
[design/Cryosphere.md](../../design/Cryosphere.md)), drawn on the ocean
under the clouds on both sides of the Cesium swap.  `earth/index.json`
turns it on (`"sea_ice": "gibs"`); the code is `js/scene/seaice/`.  **The
`W` key** and the *Sea ice* switch in Earth's atmosphere section turn it
off and on (`Scene.toggleSeaIce`, the `W` setting, `s=W` in a link for off).

### Source: NASA GIBS's passive microwave

The simulation day's sea ice concentration, from GIBS (`seaIceSource.js`):

| Date | Layer | Grid |
|---|---|---|
| from 2002-09-01 | `GHRSST_L4_MUR25_Sea_Ice_Concentration` | EPSG:4326, `2km` level 1: 3 × 2 tiles of 512 px, 144° each, 0.28° a pixel; the map is the mosaic's top left 1280 × 640 |
| 1978-10-26 to 2002-08-31 | `SSMIS_Sea_Ice_Concentration` (NSIDC's SMMR/SSM/I/SSMIS) | EPSG:3413 and 3031 polar stereographic, `1km` level 0: 2 × 2 tiles a hemisphere at 8,192 m, reprojected (Snyder's ellipsoidal formulas, within a metre of PROJ) |
| the present | the latest day (GIBS's default is yesterday's) | |
| before 1978-10-26, or the future | the same calendar day of 1979, or of the latest year (`standin` in the status) | |

Each is a colour-mapped PNG whose palette index is the colour map's `ref`
(`colormaps/v1.3/GHRSST_Sea_Ice_Concentration.xml`, `SSMIS_…`; every entry
of both checked 2026-11-22), so the tiles are decoded to their indices
(`png.js`, PNG's own filters over `DecompressionStream`), not to colours:
exact, and testable in bun with no DOM.  MUR25's index is percent + 1 (0 no
data, land); SSMIS's is (i − 5) × 0.4%, with the pole hole (1) taken as
ice and coast, land and missing as no data.  Below 15%, NSIDC's ice edge,
it's open water.  A day is 8 tiles at most and **41 KB** for both
hemispheres (MUR25, 2026-03-10), against the clouds' 1.2 MB.

**Whole days.**  GIBS answers a day missing from a layer (MUR25 has a few:
2021-02-20 and 21, 2022-11-09, 2023-02-02 and 03, 2023-04-22, 2024-07-02)
with empty tiles, not a 404, so a day counts only with every tile in and
2,000 ice pixels or more (both hemispheres together never have under ~5
million km², tens of thousands of pixels); otherwise the day before is
tried, up to three back (SSMIS's every-other-day years try the day after
second).  If none is whole the one with the most ice is shown.

**The two records agree where both reach.**  The same day from each, over
|lat| ≥ 50° weighted by area: on 2010-03-10 the ice pixels' intersection
over union is 0.79 (MUR25 alone 2%, SSMIS alone 19%), on 2010-09-15 0.91;
SSMIS's extra is a fringe along the coasts (its 25 km land mask), and the
southern Sea of Okhotsk is outside its grid.  The fringe lies on land
celestiary's hydrosphere mask clips; on Cesium's globe it shows on the
shore (below).

**At the shore.**  The data have nothing on land, so a filtered sample at
the coast mixed the ice with land's 0 and drew a dark line of open sea
along every iced shore (headless, plain on Cesium's globe, fainter on
celestiary's).  The ice is spread two pixels into the no-data pixels next
to it (`spreadIntoLand`), and the line is gone.

### Loading

`SeaIceMap.js` is a chunk of its own, imported on the sea ice node's first
frame (`Planet.newSeaIceNode`; the first load's budget).  Its map is a
one-byte `DataTexture`, empty at first; once the date has stood for a second
the day's tiles are fetched four at a time, the map built off screen and
put in the texture in one upload, as the clouds' are.  The first map fades
in over 1.2 s from the first frame Earth is drawn with it.  While the clock
steps by days (Earth breathing) the bundled atlas's frames stand in (below),
and nothing is asked of GIBS.  The status (`c.scene.objects.earth.seaIce
.userData.map.status`) says the day wanted, the day shown, its record, any
stand-in, and each day tried.

### The atlas

Earth breathing steps the clock 30 days a second, and a day's map needs a
second of standing date and 8 tiles from GIBS, so while the clock steps the
ice comes from a bundled atlas of the record (#380's phase 2;
`seaice/atlas.js` the format, `SeaIceAtlas.js` the loader,
`tools/seaice/atlas.mjs` the build; Cryosphere.md, "The atlas").

- **Frames.**  Each is a day's map, built exactly as the app builds one
  (the same tiles, palettes, gap rules and shore spread), halved to 640 × 320
  at 0.5625°, and only the caps poleward of 36° stored (the Bohai Sea's ice
  reaches 38° N): 122,880 bytes, concentration × 255.  **Weekly** (days 1, 8,
  ... 358) from 2016 to the build's latest day, **monthly** (the 15ths) from
  1978-11 to 2015, 1,013 frames; and a **median year**, each weekly slot's
  per-pixel median over 2016-2025, for dates outside the record.  A frame
  GIBS has no day for is left out, not stored empty (SSM/I's gap,
  1987-12-03 to 1988-01-12: the blend bridges it).
- **Files.**  One a year, `public/large/earth/seaice/v1/<year>.atlas` (the
  year's frames, gzipped: 1.1 MB weekly, 0.27 MB monthly), `median.atlas` and
  `index.json` (each year's frame dates and the day each was built from);
  20 MB in all, in Git LFS, loaded with `dataUrl` (previews load
  production's).  Rebuild with `bun tools/seaice/atlas.mjs` (minutes; tiles
  cached in `tools/seaice/.cache`, `--offline` asks GIBS nothing).
- **Blending.**  The frame for a time is the two either side mixed by the
  time between them (`bracket`, `blendInto`), into a texture of its own
  (`atlasTexture`), which the shader samples in the day's map's place
  (`SeaIceMap.current`: the same layout at half the resolution).  It uploads
  only when the mix moves by a sixteenth of the gap.  A year's file loads as
  the clock reaches it, the next one ahead of it, four kept.
- **The hand-over.**  When the clock stops the day's map loads as ever and
  the atlas's frame stays until it's in, so the ice never blinks off; a day
  being loaded when the clock starts stepping is dropped.  Paused outside
  the record, the day's stand-in (another year's same day from GIBS) is
  shown as before; stepping there, the median year.
- **Measured** headless (SwiftShader, 480 × 360, no ion, clouds off),
  stepping a day at a time with `setStepDays(1)` over 62° N 60° W from 2.6
  radii: in 2025's March, June, September and December the map drew the
  atlas's frames for the time on celestiary's globe and on Cesium's (on this
  page, its layer made again about 100 times in the run), Hudson Bay
  breaking up in late June and only the central Arctic left by late
  September; GIBS was asked for no sea ice while stepping (two tiles of a day
  already in flight when it started finished loading), and only the year's
  atlas files and the next were fetched.  Stopped, the first frame still
  drew the atlas and the day's map took over once in.
- **Not an extent.**  The frames carry the shore spread (two pixels of ice
  onto the land, for the filtering), which the shader's ocean mask clips;
  summed, they overstate the ice's area, more for SSMIS's coarse coast.

### Drawing

**celestiary's Earth** (`seaIceShader.js`): a step in the surface
material's shader before `normal_fragment_begin`, which no other mod
replaces.  Over the ocean (the hydrosphere map's white), the colour goes to
the ice's (`theme.js` `seaIce`, 0xe2e8ee, snow-covered pack, about 0.8
against the Blue Marble's ice sheets' 238) by the concentration, in linear
light and times the material's colour (texture_gain) as the map's texels
are; the roughness goes to the land's and the metalness to 0, so there's
no glint off the pack.  Until the chunk is in the shader samples a 1 × 1
stand-in, no ice.  **Cesium's globe** draws an imagery layer of the same
map (CESIUM.md, "Sea ice"); the Cesium guest page (`?cesium=iframe`), of a
map of its own, of the day this page's map shows, which the view carries.

**Measured** headless (SwiftShader, 480 × 360, no ion, clouds off), 2026-04-15
15:00 UTC from 2.6 Earth radii over 62° N 60° W: Hudson Bay, Baffin Bay,
the Arctic Ocean and the Gulf of St Lawrence iced on both globes; the
pack's bright interior within 1% between them (the 90th and 97th
percentiles of the pixels the ice changed: 195 and 204.7 on celestiary's,
197 and 207 on Cesium's, of 255), and Greenland's snow, which the ice
doesn't touch, the same on both (198, 196, 194).  The medians differ more
(140 against 147), from the leads and edges, which the two filter
differently.  2026-09-12 shows the Antarctic's maximum, and 1995-04-15 the
SSMIS record (more ice off East Greenland and Labrador than 2026's).

## Lighting and exposure

The Sun is a `PointLight` of `SUN_LUMINOUS_INTENSITY` falling off as
1/d², the inverse square (shared.js; [the Sun's
light](#the-suns-light-the-inverse-square), below).  The renderer's
tone-mapping exposure follows the targeted body (`exposure.js`,
`ThreeUI._updateExposure`): π·d² / I for its distance d from the Sun, so its sunlit side renders
at its albedo — a surface facing the Sun shows its texture's colour
× `DISPLAY_GAIN` (1.5), as Cesium's layers do — easing between targets over
~0.5 s, and on the way to a body following it to the arrival's ([HDR.md,
travel](HDR.md#travel)).  Over that keyed exposure a metered gain adapts to the frame
([HDR.md, metered exposure](HDR.md#metered-exposure)): 1 wherever a
sunlit surface is in view, more at a low Sun, at twilight, at night and in
deep space, less for the Sun's disc.  A body's `texture_gain` scales its
decoded colour map to its albedo, for both ([albedo](#albedo), below).  Looking at a far
planet (targeting it) makes it the exposure target; the Sun and stars keep
the last body's.  Surfaces are non-metallic (metalness 0) except where an
ocean map adds shine.

The exposure scales, and tone-mapping waits: surfaces render into a linear,
half-float buffer in these exposure units, the atmosphere pass adds the sky
in the same units, and PBR Neutral runs once, last ([HDR.md](HDR.md)).  So a
sunlit white surface is 1.5 in the buffer (`DISPLAY_GAIN`) and shows as
`N(1.5)`, as before.  Content drawn as display values (labels, lines, grids)
goes into the buffer through the tone map's inverse (`hdr.js`
`sceneReferred`); the stars and the Sun's disc are in exposure units
([HDR.md, physical stars](HDR.md#physical-stars)).

### The Sun's light: the inverse square

The Sun's light fell off as 1/d^1.01 at 3.7e28 until #192 ("so the outer
planets aren't lost"), from before the exposure followed the target.  Since
the exposure is keyed to the target and metered over it, a targeted body
shows at its albedo whatever the falloff, so the kludge did nothing for the
target.  What it did was put every other body in the frame wrong by
(d/AU)^0.99 against a body at 1 AU: Mercury 1.4 stops dim, Venus 0.5, Mars
0.6 bright, Jupiter 2.4, Saturn 3.2, Uranus 4.2, Neptune 4.9.  At #192's
occultation Jupiter's disc rendered 8.4 times the crescent's surface
brightness, where they are within a factor of 1.6 (5.48 against 5.97
mag/arcsec²), so the meter keyed on Jupiter and dimmed the Moon.

**Now the falloff is 1/d²** (`SUN_LIGHT_DECAY` 2), and the intensity is
the Sun's luminous intensity in candela, `SUN_ILLUMINANCE_LUX` × AU²
(2.84e27): three's light units are photometric, lux for the irradiance
(1.27e5 at 1 AU), cd/m² for a surface's radiance.  Under an atmosphere
the light reaches the ground through it, the Sun's irradiance times its
transmittance there plus the sky's (composition.md, [the ground's
light](atmos/composition.md#the-grounds-light)); the keyed exposure is
the Sun's above the air, so a white surface facing the Sun at noon on
Earth is 0.93 of `DISPLAY_GAIN`, and the meter lifts the darker frame.
- **Why those units.**  Keeping the old irradiance at 1 AU (1.9e17) with d²
  would take an intensity of 3.7e28 × AU^0.99 = 4.3e39, past float32's
  3.4e38: the light's uniform would be Inf.  In lux a surface's irradiance
  runs from 8.5e5 (Mercury's perihelion) to 52 (Pluto's aphelion), and the
  shader's d² overflows only past 2^64 m (1,950 ly), where three's own
  `length()` of the light's vector already does (`sunLight.test.js`
  replays three's `getDistanceAttenuation` in float32 from 0.31 AU to
  1,000 AU, within 1e-6 of doubles; past 2^64 m the light is 0, not NaN).
- **What doesn't move.**  Every rendered value at 1 AU is what it was: the
  keyed exposure is π·`DISPLAY_GAIN` over the irradiance, in whatever
  units, and everything else reaches the buffer through it or through
  `irradianceAt` at its own body: Earth's night lights
  (`nightLightRadiance`), the clouds (`CloudShell`), the Moon's earthshine
  (`lunarSurface.js`, and CesiumLayers `_setEarthshine`, a fraction of the
  sunlight), the sky (`skyExposure`, 1 at the body's own exposure), and the
  stars, the Milky Way and the Sun's disc (`exposureRelative`, over 1 AU's
  keyed exposure).  Cesium's layers hold stored value × the lighting law
  and are decoded by the body's gain and `exposureOf`, so `DISPLAY_GAIN`,
  `imageryScale` and `textureGain` stand (CESIUM.md, [camera and light
  coupling](../../CESIUM.md#camera-and-light-coupling)).  Earth and the
  Moon are within 0.003 AU of each other, a 0.26% change in their ratio;
  Earth's keyed exposure over 1 AU's is 0.967 at perihelion where it was
  0.983, 0.02 mag on the stars.
- **What moves** is the keyed exposure away from 1 AU, (d/AU)² times
  Earth's: 0.15 at Mercury, 2.4 at Mars, 28 at Jupiter, 89 at Saturn, 1,560
  at Pluto (it was 0.38, 1.6, 5.4, 9.7, 41).  The meter's dark end and the
  stars are absolute, over Earth's keyed exposure (HDR.md, [metered
  exposure](HDR.md#metered-exposure)), so the dark-adapted gain and the
  star field are the same from any target; a targeted body still shows at
  its albedo, now from a keyed exposure 28 times Earth's at Jupiter rather
  than 5.4.

**Checked against Horizons** (`planetPhotometry.horizons.json`, fetched by
`tools/photometry/fetchHorizons.mjs`, with the queries in the fixture):
each planet and the Moon from just off Earth (13,000 km over 0° N 0° E,
out of the air's way) at 2026-10-06 09:00 UT, #192's date, framed 80 px
across at 400×300 on SwiftShader, without ion; its light summed over its
disc in the linear composite (the atmosphere pass's `uDebug` 7) less the
background, over the exposure, in V by the Sun's irradiance at 1 AU in the
same units (V −26.74), which is how the stars are scaled: a planet's
magnitude against the star field.  Horizons is taken to the camera's
distance (≤ 2e-4 mag; for the Moon, its phase law at the camera's phase).
Luma is Rec. 709's of the stored values, lit as linear: the table was
measured before the colour maps were decoded (HDR.md, [colour
spaces](HDR.md#colour-spaces)), and its renders are not re-measured;
[albedo](#albedo), below, is what decoding and the gains do to it.

| Body | r, AU | Phase | Horizons V | Before | After | After − Horizons | Lambert sphere at the texture's mean | Its albedo against the real one, mag | Lambert's phase law against the real one, mag |
|---|---|---|---|---|---|---|---|---|---|
| Mercury | 0.455 | 65.3° | −0.04 | −1.60 | −2.45 | −2.41 | −2.46 | −0.98 (p 0.33 against 0.13) | −1.44 (0.64 down, against 2.07) |
| Venus | 0.726 | 142.6° | −4.67 | −3.28 | −3.62 | +1.04 | −3.32 | +0.36 (0.50 against 0.70) | +0.99 (3.87 down, against 2.88) |
| The Moon | 0.998 | 125.8° | −8.62 | −8.51 | −8.51 | +0.11 | | the lunar photometric function, below | |
| Mars | 1.565 | 36.4° | +1.01 | −0.42 | +0.06 | −0.95 | +0.19 | −0.44 (0.26 against 0.17) | −0.38 (0.20 down, against 0.58) |
| Jupiter | 5.309 | 8.6° | −1.89 | −3.56 | −1.76 | +0.13 | −1.71 | +0.21 (0.44 against 0.53) | −0.03 |
| Saturn, globe and rings | 9.433 | 0.35° | +0.34 | −1.89 | +0.52 | +0.19 | | | the rings, below |
| Saturn's globe | | | +0.55 | −1.82 | +0.59 | +0.04 | +0.56 | 0.00 (0.50 against 0.51) | 0.00 |
| Uranus | 19.44 | 2.3° | +5.64 | +2.60 | +5.79 | +0.15 | +5.78 | +0.08 (0.46 against 0.49) | +0.06 |
| Neptune | 29.88 | 0.35° | +7.68 | +4.35 | +8.00 | +0.32 | +8.06 | +0.38 (0.33 against 0.47) | 0.00 |

- **The falloff is right.**  Each body moved by 2.475·log10(r): Jupiter
  1.79 mag, Neptune 3.65, Mercury −0.85, the Moon 0.00.  With the specular
  lobe off the render is the Lambert sphere at its texture's mean within
  0.06 mag for every planet but Mars's 0.09 (Mercury −2.40, Venus −3.29,
  Mars +0.10, Jupiter −1.73, Saturn's globe +0.62, its oblate disc the last
  few hundredths, Uranus +5.82, Neptune +8.04), so what's left against
  Horizons is each body's own photometry, not the light: before, the giants
  were 1.7 to 3.3 mag bright, now 0.04 to 0.32 faint.
- **The texture's albedo** (then): a body's stored values were its albedo
  (Lambert's, so its geometric albedo is 2/3 of their mean), and the
  textures are pictures, stretched: Mercury's mean is 0.49, a geometric
  albedo of 0.33 where Mercury's is 0.13 (Mallama & Hilton 2018's V(1,0),
  as recalled, over its radius), so it is 1 mag bright; Mars 0.44 bright,
  Neptune 0.38 dark, Jupiter 0.21.  Now each planet's decoded map has a
  `texture_gain` to its geometric albedo ([albedo](#albedo)), so this column
  is 0 by construction.
- **The phase law**: Lambert's sphere loses 0.64 mag at Mercury's 65°
  where Mercury's regolith loses 2.07 (shadow-hiding, as the Moon's), and
  3.87 at Venus's 143° crescent where Venus's clouds, scattering forward,
  lose 2.88; at Mars's 36°, 0.20 against 0.58.  At the giants' few degrees
  they agree.  Mercury and Venus want photometric functions of their own,
  as the Moon has.
- **three's specular lobe** (MeshPhysicalMaterial's, F0 0.04 at roughness
  0.8) adds 0.02-0.05 mag at a small phase and 0.33 at Venus's crescent,
  where it is grazing.  Measured on three.js 0.171; since 0.186
  (mrdoob/three.js#33985, in celestiary from three.js 0.187) the diffuse is
  less what that lobe reflects, × (1 − F) with F Schlick's at the half
  angle: 4% at a small phase, more toward a crescent (F 0.18 at Venus's
  143°).  At the upgrade's views, in the HDR buffer, Saturn's globe came
  out 3.6% fainter, Mars 3.2% (a crescent), Earth 0.4%, the Moon unchanged
  (its photometric function replaces the line, lunarSurface.js); the
  table above is from before, not re-measured.
- **Saturn's rings** add 0.22 mag to Horizons' Saturn (Mallama & Hilton's
  ring term at this tilt, the rings 7.4° open to Earth (sub-Earth latitude
  −9.04° planetodetic), two days from opposition, so the rings' opposition
  surge is in it) and 0.07 to the render's.  The rings were display values
  then (`Rings.js`, through `sceneReferred`, their gain Saturn's sky
  `sunIntensity`), out of reach of the falloff and the exposure.  They are
  lit in exposure units now, calibrated to the same law at B = 26.6°, and
  add 0.229 mag at this view ([rings.md](rings/rings.md#lighting-the-rings-in-exposure-units)).

### Albedo

The colour maps are pictures, and a picture's level is its maker's choice:
decoded from sRGB (HDR.md, [colour spaces](HDR.md#colour-spaces)) a map has
its body's colours and contrasts in linear light, but not its albedo.  A
planet's `texture_gain` (its descriptor, `public/data/<dir>/index.json`)
sets that: the gain that makes the decoded map's mean, lit as a Lambert
sphere, the planet's measured geometric albedo, p = 2/3 × mean luma ×
gain, the measured p the table's above (Mallama & Hilton 2018's V(1, 0)
over the radius).  `standInMaps.test.js` checks each to 1%.

| Body | Mean luma, stored | Decoded | p, decoded, no gain | Measured p | `texture_gain` | Before: the render's albedo against the real, mag | Predicted after − Horizons, at the table's view |
|---|---|---|---|---|---|---|---|
| Mercury | 0.493 | 0.262 | 0.175 | 0.13 | 0.745 | −0.98 | −1.43 |
| Venus | 0.753 | 0.538 | 0.359 | 0.70 | 1.951 | +0.36 | +0.68 |
| Mars | 0.386 | 0.135 | 0.090 | 0.17 | 1.887 | −0.44 | −0.51 |
| Jupiter | 0.655 | 0.412 | 0.275 | 0.53 | 1.930 | +0.21 | −0.08 |
| Saturn's globe | 0.756 | 0.544 | 0.362 | 0.51 | 1.407 | 0.00 | +0.04 |
| Uranus | 0.683 | 0.428 | 0.285 | 0.49 | 1.719 | +0.08 | +0.07 |
| Neptune | 0.498 | 0.229 | 0.153 | 0.47 | 3.077 | +0.38 | −0.06 |

- **What was measured and what computed.**  The means are measured, over
  each map's texels by area (`tools/textureMeans.py`, decoded as the GPU
  decodes them); the gains are computed from them.  The last column is
  predicted, not rendered: the table's "After − Horizons" less its albedo
  column, since the albedo is now right by construction; what's left is
  each planet's phase law against Lambert's (Mercury's and Venus's want
  photometric functions of their own, above) and the specular lobe.  To
  re-measure, the table's views, summed in the linear composite (above).
- **Decoding alone** darkened every map, by 0.36 mag (Venus, Saturn) to
  0.84 (Neptune) and 1.14 (Mars): the decode of a mean is more than the
  mean of the decoded values, the more so the more contrast the map has.
  With the gains, Mercury renders 0.98 mag fainter than it did, Mars 0.44,
  and the giants within 0.4 of before.
- **More than 1.**  A Lambert sphere's p is at most 2/3, so a planet whose
  p is over that (Venus) or near it, at its brighter texels, takes albedos
  over 1: Venus's mean is 1.05 (its red 1.32), Jupiter's bright zones and
  Neptune's blue (2.2) over 1 too.  Neither is a Lambert surface (their
  clouds scatter back, as the Moon's regolith does); the gain gets the disc
  at full right, and the phase law is a photometric function's to fix.
- **Neptune's colour.**  The map's linear blue is 6 times its red, a
  stretched picture's; Neptune's is nearer 1.5 times.  The luma is right;
  the hue is the picture's.
- **The Moon** keeps its gain, 0.4448, and its map isn't decoded ([the
  Moon's photometry](#the-moons-photometry)).
- **Earth** has no gain: its decoded Blue Marble is near measured surface
  reflectances (the Sahara's red 0.56, Antarctica 0.83, the Amazon's green
  0.03, which as stored were 0.78, 0.92 and 0.18), and its disc's light is
  mostly its clouds' and its sky's, fitted on their own (the clouds' 0.83,
  above; its atmosphere's, at the physical gain since its aerosol and
  ozone are in the data: composition.md, "Earth's air"; before, a
  `sunIntensity` of 21 fitted against Cesium's side, which decodes the same
  imagery).  Its ground's mean luma went from 0.163 to
  0.094; the whole disc's light against Earth's geometric albedo (0.367)
  wants a re-measure.  That 0.367 is the disc's, its air and clouds in it,
  so it isn't the ground's: the atmosphere's tables take the decoded Blue
  Marble's mean, 0.0976 / 0.0934 / 0.0878 (`textureMeans.json`), as the
  ground under the air (`atmosphere.groundAlbedo`; composition.md, [the
  ground under the air](atmos/composition.md#the-ground-under-the-air)).
  The Blue Marble is MODIS's surface reflectance, corrected for the air,
  so the pass's haze isn't laid over a haze in the picture: over the Kazakh
  desert from 400 km the drawn ground is 1.5 × its albedo (0.21 / 0.15 /
  0.08, warm) × μ_s to the third digit, no tint, ambient or specular in it,
  and the disc's cool colour there is its air's at an oblique view and a
  low Sun (composition.md, [the disc from low
  orbit](atmos/composition.md#the-disc-from-low-orbit)).  The ground is
  lit through the air: the Sun's light times its transmittance to the
  ground, and the sky's (composition.md, [the ground's
  light](atmos/composition.md#the-grounds-light)), for every body with an
  atmosphere while its air is the pass's.  The ground's albedo follows the
  month: `textureMeans.json` has each month's Blue Marble mean under
  `monthly` (`tools/textureMeans.py`), 0.061 (August) to 0.100
  (February), which Earth's `atmosphere.groundAlbedo` holds (composition.md,
  [by the month](atmos/composition.md#the-grounds-albedo-by-the-month)).
- **The moons** have no gains yet: decoded, each is 0.4 to 1.6 mag darker
  than it rendered, and the descriptors' `albedo`s are a mix of kinds (and
  some wrong: Phobos's 1.0 for about 0.07).  Their decoded p with no gain:
  Io 0.147, Europa 0.244, Ganymede 0.108, Callisto 0.115, Titan 0.193, Rhea
  0.317, Dione 0.323, Tethys 0.308, Iapetus 0.131, Hyperion 0.268, Janus
  0.174, Titania 0.052, Oberon 0.052, Triton 0.356, Proteus 0.193, Phobos
  0.039, Deimos 0.079, Pluto 0.283, Charon 0.134, 2026 ED138 0.097.  A gain
  each, to a measured V geometric albedo with its source, is the follow-up.

**#192's occultation view, re-measured** (the user's link at 1000×597,
4.55″ a pixel, ev=10, without ion; airless, the composite over the air's
transmittance; the last two columns at EV 0, in exposure units):

| | Jupiter's disc, mag/arcsec² | The crescent's lit mean, mag/arcsec² | Jupiter over the crescent, per unit area | The meter's gain over Jupiter's keyed exposure | The crescent's mean / 90th percentile | Jupiter's centre |
|---|---|---|---|---|---|---|
| Horizons | 5.48 | 5.97 | 1.57 | | | |
| Before | 3.74 | 6.05 | 8.4 | 2.09 | 0.17 / 0.39 | 1.87 |
| After | 5.53 | 6.05 | 1.61 | 1 | 0.43 / 0.96 | 0.89 |

Jupiter is now the crescent's match, as in the photographs, and the
frame's exposure is the Moon's: the crescent comes up 2.5 times (1.3
stops) at the same EV, as the meter no longer holds the frame down for an
over-lit Jupiter.  At the user's ev=10 the crescent and Jupiter are both
saturated, as before, and the earthlit side is brighter; ev≈8.7 gives the
old balance.

**What else was checked** (every user of `SUN_LIGHT_DECAY`,
`SUN_LUMINOUS_INTENSITY`, `irradianceAt`, `exposureAt` and the light):
- the meter's anchor (`ThreeUi._sunlitBodies`, `sunlitBodyGain`) takes a
  body's keyed exposure against the target's, which is now the physical
  ratio; the dark end and the stars are absolute, so unchanged;
- the far points (a planet's and a moon's marker, `farPoint.js`) are
  display values, not lit: unchanged, and still 4-5½ mag bright for
  Jupiter's moons (#192's proposal of points of reflected light stands);
- small discs (`smallDisc.js`) are three's lighting scaled by coverage, so
  they follow the light with no constant of their own;
- the atmosphere pass's `sunIntensity` is relative to the body's own
  irradiance (`skyExposure`, 1 at its keyed exposure by any falloff), so
  the falloff never reached it.  But the outer bodies' values fell with
  distance (Jupiter 6, Saturn 4, Uranus 2.8, Neptune 2.2, Titan 1.0, Pluto
  0.7, Triton 0.6), from #55, when `sunIntensity` was the Sun's light at
  the body ("sun is dimmer than Earth (greater orbital distance)", its
  test); since the sky took the body's irradiance in exposure units (#86's
  PR A) that was counted twice.  Proposed here and done in its follow-up:
  every body but Earth takes the physical π·`DISPLAY_GAIN`, 4.71
  ([composition.md, per-body data](atmos/composition.md#per-body-data));
- the guide's planet page (`guide/Planet.jsx`) put its Sun 1.7 AU away,
  which the old falloff hardly noticed: it is at 1 AU now, where the
  guide's exposure is.

### The Moon's photometry

The Moon isn't a Lambert surface, and lit as one it was 3.25 stops too
bright at #192's crescent (HDR.md, [a star beside the Moon](HDR.md#a-star-beside-the-moon)).
Both Moons, celestiary's mesh (`lunarSurface.js`) and Cesium's tileset
(`sunlitShader`), now take their light from one function,
`lunarPhotometry.js` (GLSL `LUNAR_PHOTOMETRY_GLSL`, shared by the two
shaders), for `photometry: 'lunar'` in earth/moons/moon/index.json and bodies.js:

- **Lunar-Lambert** (McEwen 1991; the Moon's L(α) from McEwen 1996, as
  USGS ISIS has it): I/F = A · f(α) · [2L(α) μ0/(μ0 + μ) + (1 − L(α)) μ0].
  Lommel-Seeliger's term keeps the full Moon's disc flat to the limb and
  brightens the bright limb at partial phase; Lambert's takes over as L
  falls to 0 by 104°, so a crescent falls off to its terminator as μ0.
  μ0 and μ are taken from the normal-mapped normal, on celestiary's Moon
  (#199's relief) and on Cesium's tiles (the same map; CESIUM.md, "Relief
  on the Moon's tiles"), and α is each fragment's own phase angle.
- **f(α), the phase function**, is solved at each phase so the disc's
  light is JPL Horizons' phase law for the Moon, V(1, α) = 0.23 + 0.026α
  + 4e-9α⁴ (Allen's; Horizons' APmag over a lunation is this to 0.001
  mag: `lunarPhotometry.horizons.json`).  Each term's disc integral has a
  closed form, so f is exact at every phase; summing the function over
  the disc gives the law to 0.02 mag from 0° to 160° (the tests).  Past
  160° f is held (the law is fitted to ~150°).
- **The albedo**: the colour map's stored values are a linear stretch of
  I/F (the WAC mosaic's maria are 0.17 and its highlands 0.37, a ratio of
  2.1, as the Moon's measured albedos are; sRGB-decoded the ratio would be
  4.5, so they aren't decoded: `texture_encoding: "linear"`), scaled by `texture_gain` 0.4448 so the near
  side's disc at full is the geometric albedo for V(1, 0) = 0.23, 0.121
  (`MOON_TEXTURE_GAIN`: 0.121 over the map's near-side mean, 0.2716, from
  `tools/moon/textureMean.py`).  It was 1.3, on Lambert's law.
- **No specular** on the Moon (`specularIntensity` 0): the function is the
  regolith's whole reflectance, and the Fresnel sheen made this Moon's
  limb 3% brighter than Cesium's.
- **Earthshine**: the night side is lit from Earth's direction at Earth's
  geometric albedo (0.367) × its Lambert phase seen from the Moon ×
  (R⊕/d)² of the sunlight (`earthshineFraction`: 6.9e-5 at #192's
  crescent), through the same function: seen from Earth at a phase of ~1°,
  flat to the limb, where Lambert's law left out that opposition
  brightening.  Cesium's Moon had it since #203; celestiary's has it now
  too, so without ion the night side is no longer black.

At #192's view the whole Moon sums to V −8.31 (airless; Horizons −8.42),
which is what the texture predicts for the face shown: the waning crescent
is the maria's side, 0.10 mag under Horizons' uniform law, and the waxing
one at the same phase 0.10 over it (HDR.md, [a star beside the Moon](HDR.md#a-star-beside-the-moon)).

**The meter.**  A resolved sunlit body anchors the gain at which its
brightest surface is a white (HDR.md, metered exposure).  That assumed a
Lambert surface facing the Sun, 2.5 × albedo, 0.30 for the Moon at every
phase.  The Moon's brightest surface is its highlands (stored 0.366, I/F
0.163) at the function's peak on the lit disc, the limb's last 3% left out
(`lunarHighlight`: 0.163 at full, 0.066 at quarter, 0.035 at #192's
crescent), so the anchor uses that (`exposure.js` `highlightReflectance`):
at parity's 64° view the frame's brightest meter tap read 0.079 against
0.089 estimated, the gain 2.3 → 4.5 (with 0.30 the highlands would have
shown at a third of the anchor's level).  The stars and earthshine keep
their physical ratios to it.  Other bodies are unchanged: they stay
Lambert.  Mercury and the airless moons would want a photometric function
of their own (Hapke's, fitted per body); that's not done.

## Small discs

A body a few pixels across (Jupiter from Earth through a telescope's
field: 9 px at 0.91° over 879 px) is drawn smooth and at its size
(`smallDisc.js`, #192).  The scene buffer has no multisampling, so the
mesh lit each pixel all or nothing by whether its centre fell inside: a
blocky octagon whose pixel count, and brightness, jumped as it moved.
Under 24 px of radius, and farther than 20 radii:

- **The mesh is grown** by 1.5 px (twice that for off the view's axis) in
  the vertex shader (`uDiscInflate`), so every pixel the disc touches gets
  a fragment.
- **Each fragment covers what the disc covers** of its pixel: the ray's
  closest approach to the body's centre against the radius, over the
  pixel's width there (`fwidth` of the ray's direction, so off the axis
  too).  The colour is scaled by it, over black (the surface stays
  opaque), and a fragment the disc misses is discarded.  So the disc's
  light is its area's, to the pixel, as it moves.
- **Each fragment is shaded where its ray meets the sphere**, or for a
  pixel the disc only partly covers, at the middle of the part it covers:
  the normal and the texture coordinate are worked out from the ray (the
  grown mesh's own are a bigger sphere's, which squeezed the texture and
  the limb inward), the texture sampled with the gradients of a seam-free
  copy of the longitude.  Jupiter's belts show at 13 px across (0.63°).
  Bump and night-light maps keep the mesh's coordinates, which at these
  sizes is a fraction of a pixel off.
- **Each fragment writes the sphere's depth** (`gl_FragDepth`) where its
  ray meets it, or at the limb for a pixel the disc only partly covers.
  The grown mesh's own depth is up to its margin over the surface: at 22
  radii Earth's was 1,000 km up, over the top of its air, so the
  atmosphere pass marched no air over the disc, and Earth, whose look is
  mostly its sky's light (`sunIntensity` 21), was a tenth as bright from
  20 radii out as just inside, where the small disc hands over to the
  mesh (the summed light round it 150 at 22 radii, against 1,470 at 12;
  now 560, and 652 and 636 either side of 20 radii).  It is also the depth
  the far points and labels test against.
- **A moon a few pixels across in transit has a dark rim** over its
  planet: what lies behind a partly covered pixel doesn't show through.
- **The mesh reaches until its disc is the far point's size** (2 CSS px;
  `farPoint.js` `meshReach`), not a fixed 500 radii: that was a 3.1 px disc
  at 45° over 640 px, but 4.2 px over 879, where Jupiter from Earth turned
  into a white 2 px square while still 4 px across, as the field widened
  past 1.9°.  Never nearer than 500 radii, which CesiumLayers' `meshRange`
  shares.

## While the maps load

A body's surface is drawn from the first frame it's wanted, before its
maps are in (`standInMaps.js`, `Planet.nearShape`): each map slot whose
image hasn't loaded holds a one-texel stand-in, swapped for the real map
from the animation loop (the surface group's `preAnimCb`) when its image
arrives.  The same slot, so the same shader program.

- **The colour map's** is its mean over the sphere in linear light, each
  texel decoded from sRGB (the Moon's read as stored: it is linear) and
  weighted by its area (cos lat), per channel
  (`js/scene/textureMeans.json`; Mars 0.198, 0.119, 0.114, which as stored
  were 0.47, 0.36, 0.36; Earth's from January's Blue Marble).  The mean of
  the decoded values, not the decode of the mean stored value (Mars's would
  be 0.186, 0.110, 0.105, Earth's a quarter of its mean), or the disc would
  step when the map comes in.  The stand-in's texel holds it sRGB-encoded,
  in the map's colour space, which the GPU decodes back (to within 1% at
  Earth's dark mean, where a linear byte rounds by 4%).  So the disc has the light the textured one
  will have on average, through every path a lit surface takes (the small
  disc, the exposure, the meter's anchor), and the map only adds detail
  when it comes.
- **The normal map's** is a flat normal (0.5, 0.5, 1): an unloaded map
  samples black, a normal of (−1, −1, −1).  A bump map that hasn't loaded
  samples a constant, which is flat already, and the ocean and night-light
  maps black, which is no ocean shine and no lights.

Before, the surface was hidden until its colour map was in (a map without
its image draws black, and the atmosphere pass hazed that into a blue
disc), and the meter held its gain while the target's surface wasn't
ready.  Going to Mars with its 2 MB map delayed, the planet was missing
on arrival, and the meter stayed at the Sun's gain (5e-6) until the map
came, then took seconds to come up.  Now it arrives at its exposure, the
colour of its mean.  A body with no mean on record (none now) still
waits for its map.

**Rebuild the means** when a colour map changes:
`tools/textureMeans.py > js/scene/textureMeans.json` from the repository
root (Pillow and NumPy).  `standInMaps.test.js` checks that every planet
and moon with a colour map has one.  The far point's hand-off uses the
same means for the light the disc will have (DESIGN.md, [the far
point](../../DESIGN.md#the-far-point)).

## Surface texture sources

**Encodings.**  Every body's colour map is a picture, sRGB-encoded, and is
decoded on each sample (`material.js` `colorMapSpace`: `SRGBColorSpace`):
Mercury's, Venus's, Earth's Blue Marble, Mars's Viking mosaic, the giants'
and every moon's but ours, and Earth's night lights.  The Moon's is the
exception, a linear stretch of I/F (below): its descriptor's
`texture_encoding: "linear"` keeps it as stored.  The maps that are data
have no colour space and are read as stored: `_terrain` (bump), `_normal`,
`_hydro` (the ocean's metalness and roughness), the rings' opacity, the
cloud coverage and the bundled cloud picture it is read from.  The rings'
colour (`ringcolor.png`) is a picture, decoded ([rings.md](rings/rings.md)).

- **Mars** (`mars.jpg`, 4096×2048): the USGS Viking MDIM2.1 colourized
  global mosaic (NASA/USGS, public domain), the imagery of Cesium's Mars,
  so the two match across the layer swap.  Equirectangular, −180° at the
  left edge.  Rebuilt from NASA Trek's WMTS tiles at level 3 (16×8 tiles of
  256 px):
  `https://trek.nasa.gov/tiles/Mars/EQ/Mars_Viking_MDIM21_ClrMosaic_global_232m/1.0.0/default/default028mm/3/{row}/{col}.jpg`,
  stitched and saved as JPEG at quality 0.85.  A picture: decoded, and
  scaled to Mars's geometric albedo by `texture_gain` 1.887 ([albedo](#albedo)),
  as Cesium's Mars is (`textureGain`).
- **Earth** (`earth/blue-marble/2004-MM.jpg`, 4096×2048, one per month):
  NASA's Blue Marble Next Generation (NASA Earth Observatory, public
  domain), the cloud-free mosaic for each month of 2004, from
  `https://eoimages.gsfc.nasa.gov/images/imagerecords/{ID rounded down to 1000}/{ID}/world.2004MM.3x21600x10800.jpg`,
  with record IDs, January to December: 73938, 73967, 73992, 74017, 74042,
  (none), 74092, 74117, 74142, 74167, 74192, 74218.  Scaled to 8192×4096, and from
  that to the 4096×2048 texture celestiary loads and to Cesium's base
  layers: that same file as a single image over the whole globe (Cesium's
  `SingleTileImageryProvider`, so one image where the first two tile levels
  were ten popping in; from the one download, below), and over it
  geographic 512 px tiles, levels 0-3 (`2004-MM/{z}/{x}/{y}.jpg`), used from
  globe level 3: 4096 px across is level 2 of 512 px tiles, so levels 0-2
  of the pyramid are the same picture, cut up.  No new data: the tiles of
  `2004-MM/0/` to `2/` are no longer requested (about 1.2 MB a month, 14
  MB in all), and can go once nothing else reads them.
  Same −180° left edge as before.  NASA has no June: it's May and July
  blended.  `earth/index.json` `texture_monthly` makes the map follow the
  simulation date, two months blended by the day (`monthly.js`,
  `monthMaps.js`, `Planet.monthlyMap`; [below](#the-months-blended-by-day)).  Earth's
  atmosphere `sunIntensity` was 30, matched to Cesium's Earth over the same
  imagery (median ratio 1.00 over the disc from 20,000 km; at 60 the haze
  made celestiary's Earth ~1.7x as bright, and the swap to Cesium darkened
  it); it is 21 since the atmosphere pass integrates multiple scattering
  (composition.md), re-fitted to hold the sky's luma.

#### The months blended by day

Each month's Blue Marble is a mosaic of that month, so it is taken as the
month's middle, and a date between two middles shows the two mixed by the
time between them (`monthBlendOfJulianDay`): the 16th of a 31-day month at
noon is that month alone, its 1st about half the month before (June's middle
is the 16th at 00:00, July's the 16th at 12:00, so the 1st of July is 15 /
30.5 of July).  Before, the map stepped at each month's first, and a
timelapse over a season jumped twelve times a year; now the steppe browns and
the snow comes down through the autumn without a step.  The calendar month
is the heavier of the two but for hours round its first, where the two weigh
about the same.

- **celestiary's Earth** (`monthMaps.js`): two textures, the material's
  `map` and a second, mixed in the surface shader's map sample (three's
  `map_fragment`, `monthMapShaderMod`), in linear light (both decoded from
  sRGB as sampled).  Each holds a month; when the blend moves to a month
  neither holds, the one no longer shown takes it, so a timelapse loads and
  uploads each month once, as before.
- **No jump when a map arrives.**  A month's shown share moves toward its
  share of the blend by at most `MONTH_FADE_PER_S` (2) a second, and is
  wanted at 0 until its picture is in (`stepMonthShares`): a month arriving
  fades in over a quarter to half a second, and a timelapse slower than two
  months a second follows the blend exactly.  After a jump in date, the
  months shown before stay until one of the new blend's is in.  The first
  map over the stand-in shows at once, as it did.
- **Loads.**  The heavier month is fetched at once, the one picture the
  first load fetched before; the lighter only once the scene is on screen
  (`Scene.revealed`) and its share is over `LIGHTER_MIN` (2%), so the
  homepage's first load is unchanged and a date near a month's middle never
  fetches the neighbour.  Both through `sharedImage.js`, so Cesium's base
  layers and the clouds take the same downloads.
- **Cesium's globe** blends the same two months by the same shares, as two
  stacks of imagery layers (CESIUM.md, [Data](../../CESIUM.md#data)).
- **The ground under the air** (`groundLight.js`): its albedo is the two
  months' means mixed by the blend's weight (the mean of the mix is the mix of
  the means), and the multiple scattering is made again only when that moves
  past `GROUND_ALBEDO_REBUILD` (0.004) in a channel, as before: from
  October's middle to November's (0.011 apart in blue) the tables are made
  twice, where the step at the 1st made them once; three times at most (May
  to June, 0.014), and none from July to August (0.0008).
- **The clouds' unmixing** ([above](#from-a-picture-to-coverage-unmixing-over-the-blue-marble))
  stays against the day's calendar month's Blue Marble alone: a day's map is
  built once, and the month's picture is the heavier part of what the
  surface shows but for the hours round the first, where the blend is
  about half each.  Unmixing against the blend would need both months decoded
  for each day built (two 4096 × 2048 decodes), for a ground off by at most
  half a month's change.

#### One fetch of the month's Blue Marble

The month's `2004-MM.jpg` (845 KB for October) is wanted three ways: as the
surface's colour map (`Planet.monthlyMap`, an `<img>` in a three.js
`Texture`), as the ground the clouds are unmixed against (`CloudMap._ground`,
decoded to the cloud map's pixels), and as Cesium's base layer
(`monthlyBaseLayer`, which takes a URL).  Each used to load it its own way, at
its own time: an image load when Earth was built, a `fetch()` when the date
had settled (a second and more later), Cesium's own XHR when its layer
started (seconds after that).  Three requests for the same bytes, and the
ones that overlapped went to the network twice.  The browser's cache answered
the later ones only once the first had finished.

`sharedImage.js` fetches a URL once, keeps the `Blob`, and each consumer takes
what it needs from it: `sharedImage()` (a new `<img>` from a `blob:` URL of
it) for the surface, `sharedBlob()` for the clouds, `sharedObjectUrl()` (the
one `blob:` URL) for Cesium.  Entries are kept for the session, one per month
visited, about 0.8 MB each, at most 12.  If the fetch fails, the surface's
image and Cesium's layer load the real URL themselves, as they did, and a
later ask fetches again.  A new consumer of a bundled image that others share
should go through it too.  Measured: the Earth permalink in AGENTS.md's
example asked for `2004-10.jpg` three times, and asks once.

- **Moon** (`moon.jpg`, 4096×2048): the LRO WAC global mosaic (NASA/GSFC/
  Arizona State University, via the USGS; public domain), the imagery of
  Cesium's Moon.  Same layout and recipe, from
  `https://trek.nasa.gov/tiles/Moon/EQ/LRO_WAC_Mosaic_Global_303ppd_v02/1.0.0/default/default028mm/3/{row}/{col}.jpg`.
  Its stored values are a linear stretch of I/F, so it is not decoded
  (`texture_encoding: "linear"`); `earth/moons/moon/index.json` sets
  `texture_gain` 0.4448, which makes them the Moon's normal albedo
  ([the Moon's photometry](#the-moons-photometry)), and Cesium's Moon takes
  the same gain (`CESIUM_BODIES.moon.textureGain`), over ion's copy being
  stored 0.815× as bright (`imageryScale`; CESIUM.md, "The Moon's
  photometry").  (It was
  1.3 under Lambert's law: the mean 76/255 against Mars's 121, scaled by
  the albedo ratio.)
- **Moon relief** (`moon_normal.jpg`, 2048×1024, 620 KB; `earth/moons/moon/index.json`
  `texture_normal`): a tangent-space normal map from LRO LOLA's global DEM
  (NASA/GSFC; public domain), as Moon Trek serves it
  (`LRO_LOLA_DEM_Global_128ppd_v04`, an 8-bit PNG stretch, WMTS level 3,
  4096×2048), built by `tools/moon/lolaNormalMap.py public/textures/moon_normal.jpg 2048 90`.
  The stretch is linear: its 1 lands on Antoniadi's floor (70.4°S,
  172.4°W, −9.13 km) and its 255 on the Selenean summit (5.4°N, 158.6°W,
  +10.78 km), the DEM's known extremes, so a step is 78 m.  The heights
  are resampled to 2048×1024, blurred 0.6 px against the steps, and their
  slopes taken over each texel's true size on a 1,737.4 km sphere: median
  2.9°, 99th percentile 17°.  Same layout as `moon.jpg`.  See
  [Relief](#relief).

## Relief

A body with `texture_normal` has its slopes as a tangent-space normal map
(`<name>_normal.jpg`: x east, y north, z out, as three's SphereGeometry's
u and v; `Planet.nearShape` sets `normalMap`, and three takes the tangent
frame from the screen derivatives).  The Moon has one (#192): its
terminator was a smooth Lambert gradient where the real one is rough with
crater walls in light and shadow.  With the slopes, a wall facing away
from a low Sun goes dark and one facing it lights, so craters show along
the terminator in light and shade.

**Where it shows.**  On both sides of the swap to Cesium.  From Earth the
Moon is in Cesium's range, so with ion up it is Cesium's once its tiles are
in (#192's views A and B: active `[moon]`, fade 1), and Cesium's tileset
shader samples this same map by the fragment's longitude and latitude, its
tangent frame from the sphere's east, north and up there, and lights both
the Sun and earthshine by the perturbed normal, through the lunar
photometric function as here (CESIUM.md, "Relief on the Moon's tiles";
`js/scene/cesium/relief.js`).  Without ion, with the Cesium
layer off, and while the tiles load, it is celestiary's own Moon, through
three's `normalMap`.  The tileset's version fades out where the map is
magnified past 2 pixels a texel (gone by 8), since over the tiles' sharp
imagery its 5.3 km texels would show as blocks; celestiary's mesh draws it
at any range, as it has no sharper imagery than `moon.jpg`.

- **A normal map, not a bump map.**  three's bump map takes its slope per
  screen pixel (Mikkelsen's surface gradient over the normalized
  derivatives), so the relief flattens as the view zooms in, and Mars's
  `bumpScale` is a look, not a height.  A normal map holds the true slopes
  at the texel's size.
- **2048×1024 is the resolution of the views it's for.**  From Earth at
  0.63-0.91° (#192's views) the Moon is 520-750 px across, 4.6-6.7 km a
  pixel, against 5.3 km a texel at the equator.  Nearer, Cesium's Moon
  takes over (CESIUM.md).  4096×2048 (2.6 km a texel, 1.4 MB, so Git LFS
  under `public/large/`) would hold to a 1.3° Moon on a 1,000 px canvas.
- **No cast shadows yet.**  Slopes give each texel its own light, but a
  crater's rim doesn't shadow its floor: past the terminator's last few
  degrees of Sun, the real Moon's floors are black under lit rims, where
  here they're lit by their own slopes.  That needs a horizon map (for
  each texel, the horizon's elevation in, say, 8 azimuths, from the same
  DEM; the light is cut where the Sun is under it: Max 1988, "Horizon
  mapping"; Sloan & Cohen 2000), two RGBA textures at 2048×1024, about
  2-4 MB as PNG, so Git LFS and `dataUrl('large/moon/…')`, and a shadow
  term in the surface shader.  Proposed on #192, not added.

## Texture longitudes

Each body turns by its IAU prime meridian (#96; DESIGN.md
[body rotation](../../DESIGN.md#body-rotation-iau-prime-meridians)), so a
texture's 0° must be the IAU's 0°.  Three's sphere puts the texture's
centre column at longitude 0 (coords.js), east to the right.  A texture
centred elsewhere sets `texture_longitude`, the east longitude of its centre
column, which turns the surface mesh in the body frame (`Planet.nearShape`);
the body frame itself, and so places, permalinks and Cesium's globe, is
untouched.

Checked by marking named features at their USGS Gazetteer positions on each
texture, under 0 and under 180 (east longitude; the Galilean moons' and
Iapetus's are published as west longitude, east = −west):

| Body | `texture_longitude` | Evidence |
|---|---|---|
| Mars | 0 | Olympus Mons's caldera (18.65°N, 226.2°E) lands within 1° of its mark, Airy (5.1°S, 0°, which holds Airy-0) within 0.1° (MDIM 2.1, centred on 0° by construction) |
| Earth, Moon | 0 | The Blue Marble and LRO WAC mosaics, −180° at the left edge (above) |
| Io | 180 | Pele (18.7°S, 255.3°W), Loki (13°N, 309°W), Prometheus (1.5°S, 153°W): on the 180 marks, 105° off the 0 ones |
| Europa | 180 | Pwyll's ray crater (25.2°S, 271.4°W) at 25.6°S, 88.6°E under 180 |
| Ganymede | 180 | Galileo Regio, Osiris (38.1°S, 166.3°W), Tros (11°N, 27°W) |
| Callisto | 180 | Valhalla's rings (14.7°N, 56°W), Asgard (32.2°N, 140°W) |
| Iapetus | 180 | Cassini Regio, the dark leading hemisphere, centred on 90°W |
| Tethys | 0 | Odysseus (32.8°N, 128.9°W) |
| Dione, Rhea | 0 | The trailing hemisphere's wisps, centred near 270°W |
| Titania | 0 | Ursula (12.4°S, 45.2°E) and Messina Chasmata; Voyager's southern hemisphere only |
| Oberon | 0 | Hamlet's dark floor (46.1°S, 44.4°E) |
| Jupiter | (`texture_rotation`) | Below |
| Mercury, Venus, Saturn, Uranus, Neptune, Titan, Pluto, Charon, Triton, Phobos, Deimos, Janus, Hyperion, Proteus | 0, unverified | No identifiable feature: Mercury's map has no Caloris and looks synthetic; Venus's and Titan's are clouds and haze; the giants' are bands (Neptune's 1989 dark spot is long gone); Pluto's, Charon's and Triton's are 128 px pre-New Horizons maps; the small moons' are generic cratered textures, Phobos's in a square projection |

**Jupiter's clouds** turn with System II (W = 43.3° + 870.270° d), not the
IAU's System III (the interior's, from the radio period), 0.266°/day
faster, about 97° a year.  A texture fixed in System III would put the
Great Red Spot anywhere.  So `jupiter/index.json`'s `texture_rotation` turns the
surface mesh (`iauRotation.textureTurn`) to put the texture's spot, which
is at 91.7°E in the texture (the centroid of its reddest pixels, 26°S), at
its observed System II longitude: 46° + 21°/yr from 2023-10-01, which fits
216° on 2014-09-08 and 349° in 2021 January (Sky & Telescope's transit
predictions, from JUPOS) and 46° on 2023-10-01 (Stellarium's default)
within 1°.  The spot's drift isn't steady, so it's good to ~20° within a
few years of 2023, worse further out.  The body frame stays System III, so
Horizons' sub-observer longitudes, which are System III, match it.
