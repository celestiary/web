# Changelog

What's new in celestiary, newest first, by month. Each entry says what you can now see or do, and
links the pull requests and issues behind it, the epic it belongs to and, where there is one, a link
that opens the view.

This is the user-facing record. [ROADMAP.md](ROADMAP.md)'s *Done recently* stays the planning record.
A PR that changes what users see adds its entry here, in the same PR, as it does for the roadmap.
Housekeeping, refactors, CI and documentation fold into one "Behind the scenes" line a month.
Entries before 13 October 2026 were drafted from the merged pull requests by `tools/changelog/` and
edited by hand; the epic of an older entry is the one its topic belongs to in the roadmap.

`public/data/changelog.json`, which the app reads, is built from this file: run `yarn changelog` after
editing it. The format is in [tools/changelog/README.md](tools/changelog/README.md); an entry is:

```markdown
### A one-line headline: what you can now see or do

A sentence or two, plain and concrete.

- Date: 2026-10-13
- PR: [#242](https://github.com/celestiary/web/pull/242)
- Issue: [#241](https://github.com/celestiary/web/issues/241)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@...) or none
- Image: ![What it shows](public/images/home/earth.webp)
- Featured: yes
- Kind: fix
```

`Issue`, `Epic`, `Image`, `Featured` and `Kind` are left out when there are none. `Permalink: none` marks an
entry that has no view to open yet. **`Featured: yes` marks the entries worth announcing**: What's new
shows only those until the visitor asks for all the updates, the social post drafts (`yarn posts`)
are made only from them, and the post that announces one, once it is live, is linked from its entry.
A PR that adds an entry decides whether it is featured: a new thing to see or do, with a view to
open; not a polish or a lesser feature. **`Kind: fix` marks a fix**: something that was broken,
wrong or a regression and now isn't; anything that adds or improves what you can see or do is a
feature, the default. Featured and kind are independent: a major fix can be featured.

## December 2026

### Smooth flights to Earth, the Moon and Mars

Flying to a planet or moon no longer stutters as it comes into view or as you arrive. Its surface, its air and the labels
you'll see there are now readied a little at a time on the way, while it's still a point of light, instead of all at
once on the frame it first shows.

- Date: 2026-12-20
- PR: [#423](https://github.com/celestiary/web/pull/423)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none
- Kind: fix

### Stars on the way from the homepage

Flying from the homepage to a planet now shows the star field on the way. The exposure used to stay set for the Sun's
glare until the planet filled the view, so the space between was black; now it adapts quickly, like a camera, to the
dark sky the camera crosses. The planet comes in overexposed but with its clouds showing, the brightest stars still
round it, and settles to its own exposure as you arrive.

- Date: 2026-12-16
- PR: [#422](https://github.com/celestiary/web/pull/422)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none
- Kind: feature

### No holes in the clouds beside you when you fly just above them

Flying a few hundred metres over the top of a cloud deck, clear patches with straight edges could open in the clouds beside you,
and as you came lower the clouds in the distance went missing. They're there now.

- Date: 2026-12-15
- PR: [#421](https://github.com/celestiary/web/pull/421)
- Issue: [#169](https://github.com/celestiary/web/issues/169)
- Epic: [#111](https://github.com/celestiary/web/issues/111) Gas giants, rings, auroras, clouds
- Permalink: [Open this view](https://celestiary.org/#sun/earth@40.2039,-109.2496,2.235km;t=9845.270062jd;cq=0.2013,0.4373,0.3708,0.7942;fov=45deg;s=alpoGvLF;time:pause)
- Kind: fix

### Rounder, billowier clouds up close

Earth's clouds seen from inside the air were flat-topped slabs with straight sides. They now have domed, lumpy tops,
flat bases and wispy edges, like real cumulus, still where the day's satellite picture puts them.

- Date: 2026-12-14
- PR: [#420](https://github.com/celestiary/web/pull/420)
- Issue: [#169](https://github.com/celestiary/web/issues/169)
- Epic: [#111](https://github.com/celestiary/web/issues/111) Gas giants, rings, auroras, clouds
- Permalink: [Open this view](https://celestiary.org/#sun/earth@30.5956,-110.0956,1.889km;t=9844.414666jd;cq=0.0354,0.8069,0.4802,0.3422;fov=45deg;s=alpoGLF;info:closed)
- Featured: yes

### No hole in Earth's ground when you zoom fast from high up

Zooming in and out quickly or shaking the camera high over Earth, most of all over the night side, could open a round hole in the
ground below the camera for a moment, with the stars and the Sun's glare showing through it. The ground now stays whole.

- Date: 2026-12-02
- Kind: fix
- PR: [#411](https://github.com/celestiary/web/pull/411)
- Issue: [#314](https://github.com/celestiary/web/issues/314)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: none

### No more flicker in Earth's air when you zoom fast

Zooming quickly in and out of the atmosphere, or shaking the camera, could make Earth's air flicker for a frame, most of all on
the night side: the ground's detailed layer sometimes arrived for where the camera had been a moment before. Its late frames now
line up with the camera, at night too.

- Date: 2026-12-02
- Kind: fix
- PR: [#410](https://github.com/celestiary/web/pull/410)
- Issue: [#314](https://github.com/celestiary/web/issues/314)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: none

### Smoother low over Earth

Close to the ground, Earth's detailed terrain now hands each frame to celestiary in a fraction of the time: on an Apple M2 at
377 m over Australia, 38 frames a second instead of 24, with celestiary's own work per frame a third of what it was with the
terrain drawn on the same page.

- Date: 2026-12-02
- PR: [#408](https://github.com/celestiary/web/pull/408)
- Issue: [#314](https://github.com/celestiary/web/issues/314)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-26.3439,133.7373,377m;t=9830.730149jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF)

### Earth's detailed ground comes in sooner up close

Low over the ground, Earth's detailed terrain and imagery used to wait for every tile out to the horizon before showing,
about a minute. It now comes in as soon as everything in view has a tile, and sharpens from there.

- Date: 2026-12-01
- PR: [#405](https://github.com/celestiary/web/pull/405)
- Issue: [#314](https://github.com/celestiary/web/issues/314)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-26.3439,133.7373,377m;t=9830.730125jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF)

### Detail on the ground right under you

Low over remote ground, like the outback, the land just below the camera used to turn flat orange, showing only the
month's colour with no texture, until you rose higher. It now keeps the finest detail the imagery has there, softer up
close but never flat.

- Date: 2026-12-01
- PR: [#403](https://github.com/celestiary/web/pull/403)
- Issue: [#314](https://github.com/celestiary/web/issues/314)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-26.3439,133.7373,377m;t=9830.730125jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF)
- Kind: fix

### The sea ice breathes with the seasons

Open *Earth breathing* and the Arctic's ice now grows through the winter and shrinks back each summer as the year runs,
and the Antarctic's does the opposite, on both of Earth's globes. It comes from a bundled record of the satellites' sea ice,
weekly since 2016 and monthly back to 1978, so it keeps up with a year in twelve seconds; stop the clock and the day's own
ice from NASA takes over.

- Date: 2026-12-01
- PR: [#398](https://github.com/celestiary/web/pull/398)
- Issue: [#396](https://github.com/celestiary/web/issues/396)
- Epic: [#380](https://github.com/celestiary/web/issues/380) Earth's cryosphere
- Permalink: [Open this view](https://celestiary.org/#sun/earth@50,69.8893,7Mm;t=9504.810753jd;cq=-0.5614,0.2476,0.1411,0.7769;fov=45deg;s=FYi;time:step=1d,rate=32;apps:open,view=breathing)
- Featured: yes

### The homepage's Earth card opens on the day side

At night over the Americas, the Earth card used to open on a nearly black globe with a thin lit crescent. Now, when the Pacific
and South America are in the dark, it opens over the side of Earth where it's daytime, at the same height and angle, under the
latest day's clouds.

- Date: 2026-12-01
- PR: [#394](https://github.com/celestiary/web/pull/394)
- Epic: [#279](https://github.com/celestiary/web/issues/279) The interface: a design system, progressive reveal, phones and AR
- Permalink: none

### Smoother low over Earth: Cesium now draws on a page of its own

Earth's detailed terrain and imagery (and the Moon's and Mars's) now come from Cesium running on a page of its
own, beside celestiary's, so its work no longer slows celestiary's. Low over terrain while tiles stream in, the
frame rate went from 28 to 37 on a laptop; high up, nothing changes. If that page can't load, Cesium runs inside
celestiary's page as before.

- Date: 2026-12-01
- PR: [#391](https://github.com/celestiary/web/pull/391)
- Issue: [#314](https://github.com/celestiary/web/issues/314)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-26.3439,133.7373,377m;t=9830.730113jd;cq=0.4606,-0.4578,0.7574,0.0683;fov=45deg;s=alpoGLF)

## November 2026

### Switch the Sun's view, and replay its eruptions

The Sun's info panel now has the choice the homepage's card opened: under **Seen in**, pick visible
light or extreme ultraviolet, the view of a space observatory's instruments. A new **History** section
lists five eruptions from 1989 to 2024: click one to go to its date and watch the ejection lift off.
They are the simulation's own eruptions, drawn from each year's real sunspot numbers, not recorded
events.

- Date: 2026-11-24
- PR: [#384](https://github.com/celestiary/web/pull/384)
- Epic: [#164](https://github.com/celestiary/web/issues/164) Stars up close: a dynamic Sun, and every star from its physical parameters
- Permalink: [Open this view](https://celestiary.org/#sun@-66.1274,-158.6274,22.910215Gm;t=5173.211805jd;cq=0.4448,-0.4441,0.271,0.729;fov=7deg;s=alpoGxF;time:rate=64;layers:sun=euv)

### Sea ice on Earth, day by day, from 1978 to yesterday

The oceans used to stay open all year. Now Earth shows the sea ice that satellites saw on the day you're looking at: the
Arctic frozen to Hudson Bay and the Gulf of St. Lawrence in April, the Antarctic pack spreading past 60° south in September,
and back through every winter to 1978. Press `W`, or use the *Sea ice* switch in Earth's atmosphere section, to turn it off and on.

- Date: 2026-11-22
- PR: [#383](https://github.com/celestiary/web/pull/383)
- Issue: [#381](https://github.com/celestiary/web/issues/381)
- Epic: [#380](https://github.com/celestiary/web/issues/380) Earth's cryosphere
- Permalink: [Open this view](https://celestiary.org/#sun/earth@62,-60,10.193616Mm;t=9601.125001jd;cq=-0.4416,0.7166,0.2506,0.4781;fov=45deg;s=iF;time:pause)
- Featured: yes

### A compass near a planet: north up, or level, in a tap

Near a planet a small compass shows which way north is on the ground below. Tap it to turn north up, tap again to
level the view to the horizon (or look straight down from high up), and drag round it to turn.

- Date: 2026-11-22
- PR: [#369](https://github.com/celestiary/web/pull/369)
- Issue: [#361](https://github.com/celestiary/web/issues/361)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@7.0316,-7.5554,624m;t=9819.841738jd;cq=-0.3849,0.6474,-0.3869,-0.5319;fov=45deg;s=alpoGF;time:pause)
### Earth breathing: an app that steps the clock from noon to noon, and watches the seasons go round

Open *Earth breathing* from the apps drawer, or search for it, and the camera flies to Earth over Central Asia while the clock jumps a whole day at a time, always landing at local noon under the camera: the Sun stays put over the ground while a year runs by in 11 seconds.  The snow comes and goes, the land greens and browns, and the line between day and night rocks north and south with the seasons.  Its panel plays and pauses, sets the days a second and scrubs through the year; the time panel's *Step by day (solar noon)* does the same from wherever you are.  Links also keep the exact speed you give them now: a day a second stays a day a second.

- Date: 2026-11-22
- PR: [#379](https://github.com/celestiary/web/pull/379)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@50,69.8893,7Mm;t=9504.810753jd;cq=-0.5614,0.2476,0.1411,0.7769;fov=45deg;s=FY;time:step=1d,rate=32;apps:open,view=breathing)
- Featured: yes
- Kind: feature

### Earth through the seasons: the months blend day by day, and close-up detail keeps the season

Earth's surface used to jump at the start of each month; now each day shows a mix of the two nearest months' pictures, so speed up time and the steppe browns, the snow creeps south and the spring greens come back smoothly.  Flying low with Cesium's detail imagery, the ground keeps the season's colours: the close-up photographs (mostly taken in summer) now add only their fine texture, fields, rivers and relief, over the month's colour, so November's brown steppe no longer turns into a green square as you descend.

- Date: 2026-11-22
- PR: [#377](https://github.com/celestiary/web/pull/377)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@50,70,7Mm;t=9800.791707jd;cq=0.0734,-0.8925,-0.4162,-0.1574;fov=45deg;s=alpoLF)
- Featured: yes
- Kind: feature

### The Sun's glare stays with its disc, with no black pixels in it

Looking at the Sun, its glare and its disc now move together as the view turns: before, the glare followed a frame behind, leaving a dark crescent beside the disc.  The few black pixels at the centre of the Sun's disc, seen from the ground with a wide field, are gone too.

- Date: 2026-11-22
- PR: [#378](https://github.com/celestiary/web/pull/378)
- Permalink: [Open this view](https://celestiary.org/#sun/earth@7.0316,-7.5554,624m;t=9819.841738jd;cq=0,0.9613,0,0.2755;fov=45deg;s=alpoGF;time:pause)
- Kind: fix

### The ground lit through the air: dimmer and redder toward sunset

The ground under an atmosphere was lit as if the air weren't there, as bright and white at sunset as at noon until the terminator.  Now sunlight reaches it through the air and the sky lights it too: Earth's land reddens and dims toward the terminator, the twilight ground keeps the sky's glow a few degrees past it, and Mars's ground darkens under its dust.  The Cesium layer matches across the terminator, and Earth's ground brightness follows the month's snow.

- Date: 2026-11-22
- PR: [#376](https://github.com/celestiary/web/pull/376)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@15,20.7446,20Mm;t=9233.1234jd;cq=-0.0108,0.9967,-0.0736,0.031;fov=45deg;s=alpoU)
- Kind: fix

### Earth's air as it really is: a blue limb, orange sunsets

Earth's sky is now drawn from the measured air, at its physical brightness: a clear day's haze, the ozone layer and the standard atmosphere, in place of a sky turned up four and a half times.  From orbit the limb goes from black through a thin deep blue to the surface, as the astronauts' photographs show, with the land and clouds no longer veiled, and the haze over the land lighter and less blue; from the ground the noon sky has the luminance a clear day has, and sunsets glow orange.  A new Observer setting makes a camera the observer in place of the eye: with the Sun near the field its glare is a good lens's, tens of times fainter than the eye's, so the air over Earth's limb is seen as photographs show it, not through the eye's haze.

- Date: 2026-11-21
- PR: [#375](https://github.com/celestiary/web/pull/375)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: none
- Featured: yes

### Colours as they really are: pictures decoded, the screen encoded

Surfaces are now lit in linear light and the frame is encoded for the screen, as a camera's would be: the planets come out at their measured albedos (Mercury and Mars no longer a magnitude and half a magnitude too bright), their colours no longer over-saturated, and labels and lines show their true colours.  The naked-eye star field is calibrated as before.

- Date: 2026-11-21
- PR: [#374](https://github.com/celestiary/web/pull/374)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#saturn)
- Kind: fix

### The Sun as SOHO and SDO show it: flares, eruptions and the corona

Open **The Sun erupts** on the homepage and the Sun is drawn as a space observatory's instruments show
it, not as the eye does, with a coronal mass ejection lifting off as you arrive: its disc in extreme ultraviolet, with bright active regions, dark filaments, flares
that saturate, and prominences round the limb; and round it a coronagraph's field, with the corona's
streamers and coronal mass ejections. An ejection is a cloud in three dimensions, made of thousands of
threads and puffs: a billowing front, a dark cavity, and in most of them a bright twisted core, the
prominence that erupted, which you can fly round and watch rise. It is the Sun the app already simulated by date; ordinary light hides all of this. The view gives way to the ordinary Sun once you fly away.

- Date: 2026-11-20
- PR: [#358](https://github.com/celestiary/web/pull/358), [#371](https://github.com/celestiary/web/pull/371)
- Epic: [#164](https://github.com/celestiary/web/issues/164) Stars up close: a dynamic Sun, and every star from its physical parameters
- Permalink: [Open this view](https://celestiary.org/#sun@-50.7478,-141.4986,23.604464Gm;t=8873.409722jd;cq=0.376,-0.4341,0.206,0.7923;fov=5.5deg;s=alpoGxF;time:rate=64;layers:sun=euv)
- Image: ![Four moments of a coronal mass ejection leaving the Sun, in an EUV imager's false colour](public/images/home/eruption.webp)
- Featured: yes

### The Suntan craft, modelled

Find the relay or the lander in the Suntan app and zoom in: the flight system's 3D model rides
each craft, its heat shield turned to the Sun and its sling wheel rolling along the orbit, and at
release one lander leaves the wheel and flies on alone. Up close the view adapts to the craft's
glare, its orbit line runs through it, and a link to the view brings you back to it.

- Date: 2026-11-20
- PR: [#367](https://github.com/celestiary/web/pull/367)
- Epic: [#120](https://github.com/celestiary/web/issues/120) Missions and models
- Permalink: [Open this view](https://celestiary.org/#suntan:relay@26.8162,-51.8428,34m;t=9979.535268jd;cq=-0.2435,0.3056,0.0812,0.9169;fov=45deg;s=F;time:pause;apps:open,view=suntan)

### New York's city, rebuilt from every surveyed building

*New York (3D city)* in the layers control now draws the latest Slop New York: every Manhattan building
from the city's survey, with its own footprint and height, street trees where the NYC tree inventory
puts them, subway entrances where the MTA's are, and fire escapes, storefronts and entrances up close.

- Date: 2026-11-20
- PR: [#353](https://github.com/celestiary/web/pull/353)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@40.5025,-74.0298,780m;t=9792.377067jd;cq=0.2348,-0.1201,-0.2007,0.9435;fov=45deg;s=alpoU;time:pause;layers:nyc)

### Rubin's First Look on the sky, and the survey ride says when it's there

In the Rubin Observatory app, "Rubin's image" now also lays Rubin's First Look of June 2025 on the
sky where it was taken: the Virgo Cluster, 24 square degrees of galaxies from Rubin's own image
tiles, sharper as you zoom in. Buttons under the switch turn the view to each imaged field. On the
survey cadence, the panel says when the telescope's field holds Rubin's images. A new layer draws them, one that can show other sky surveys the same way: a
link with `?sky=jwst-nircam` lays JWST's NIRCam images on the sky, the Pillars of Creation among
them. The Trifid and Lagoon nebulae, the First Look's other field, will show when CDS's tile service
answers again.

- Date: 2026-11-20
- PR: [#365](https://github.com/celestiary/web/pull/365)
- Issue: [#360](https://github.com/celestiary/web/issues/360)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: [Open this view](https://celestiary.org/#sun/ed138@-30.2446,-70.7494,2.684km;from=sun/earth;t=9630.583333jd;cq=0.1938,0.97,-0.093,-0.1132;fov=3.5deg;s=LF;time:pause;apps:open,view=rubin;apps.rubin:optics=0,image=1)

### The camera says how it's moving, and you can change it

A label by the time controls says how the camera moves: riding a planet's orbit, turning with it so the ground stays
put, standing on it, or fixed in space. It notes when the height chose for you, and lights up when that changes.
Tap it to choose another way, with each one's key; *y* turns with the planet at any height.

- Date: 2026-11-20
- PR: [#368](https://github.com/celestiary/web/pull/368)
- Issue: [#361](https://github.com/celestiary/web/issues/361)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@7.0316,-7.5554,624m;t=9819.841738jd;cq=-0.3849,0.6474,-0.3869,-0.5319;fov=45deg;s=alpoGF;time:pause)


### Zooming out after leaving a planet's orbit stays near the planet

After *f* turned following off, one scroll of the wheel threw the camera millions of kilometres out, and dragging
swung it round the Sun. The zoom and the drag now turn about the body you're looking at, so you can fly freely near
it.

- Date: 2026-11-20
- PR: [#364](https://github.com/celestiary/web/pull/364)
- Issue: [#361](https://github.com/celestiary/web/issues/361)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none
- Kind: fix

### Fly a concept mission to the Sun's surface, and read its sensors

The new Suntan app in the drawer follows Parker Solar Probe's seven Venus flybys to the Sun,
settles a relay into an orbit that turns with the Sun's surface and drops a lander to the
photosphere. Step through the mission's events, find and ride either craft, and read its
simulated sunlight, temperatures, solar wind and magnetic field as it goes. Search for "Suntan"
to open it, from the homepage too.

- Date: 2026-11-20
- PR: [#363](https://github.com/celestiary/web/pull/363)
- Epic: [#120](https://github.com/celestiary/web/issues/120) Missions and models
- Permalink: [Open this view](https://celestiary.org/#sun@65,-90,328.421067Gm;t=9979.535155jd;cq=-0.5373,0,0,0.8434;fov=45deg;s=F;time:pause;apps:open,view=suntan)
- Featured: yes

### The ground holds still under you low over a planet, and Earth's clouds stop flickering

Below 30 km the camera now turns with the planet, so the ground stays put under you and the sky turns as
time runs, as it would for someone there. Before, the ground slid by at the planet's turning (460 m/s
over Earth), and the clouds up close flickered while the clock ran.

- Date: 2026-11-20
- PR: [#359](https://github.com/celestiary/web/pull/359)
- Issue: [#344](https://github.com/celestiary/web/issues/344)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@7.0316,-7.5554,624m;t=9819.841738jd;cq=-0.3849,0.6474,-0.3869,-0.5319;fov=45deg;s=alpoGF)
- Kind: fix

### Rubin surveys the sky, visit by visit

The Rubin Observatory app's new *Survey cadence* switch has the telescope work as a survey night
does, rather than staring at 2026 ED138: 30-second visits to 3.5° fields, a few seconds' slew
between neighbours, each field visited again about 33 minutes later, and the object's field among
them. With it on, *Watch the night* rides the telescope from field to field, about a visit a
second. The night's fields are drawn on the sky as circles, the current one bright, and the panel
counts the visits and the time to the object's next. The schedule is a model from Rubin's
published survey rules, not its log, whose visit lists aren't public yet.

- Date: 2026-11-20
- PR: [#354](https://github.com/celestiary/web/pull/354)
- Issue: [#332](https://github.com/celestiary/web/issues/332)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: [Open this view](https://celestiary.org/#sun/ed138@-30.2446,-70.7494,2.684km;from=sun/earth;t=9630.783523jd;cq=-0.1325,0.8944,0.4018,-0.1454;fov=30deg;s=LTF;time:pause;apps:open,view=rubin;apps.rubin:optics=0,cadence=1)
- Featured: yes

### Rubin's discovery image, on the sky where it was taken

Turn on "Rubin's image" in the Rubin app and NOIRLab's picture of the field where Rubin found 2026
ED138 lies over the stars it shows, placed by those stars to under an arcsecond. Zoom in from the
telescope's 3.5° field and it sharpens to Rubin's own resolution; the object's path crosses it.

- Date: 2026-11-20
- PR: [#357](https://github.com/celestiary/web/pull/357)
- Issue: [#333](https://github.com/celestiary/web/issues/333)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: [Open this view](https://celestiary.org/#sun/ed138@-30.2445,-70.7494,1.689km;from=sun/earth;t=9630.807563jd;cq=0.7319,0.5529,0.1076,-0.3834;fov=2deg;s=LTF;time:pause;apps:open,view=rubin;apps.rubin:image=1)
- Featured: yes

### 2026 ED138's path stays on it in Rubin's narrowest views

With Rubin's optics limit off and the field zoomed far past Rubin's pixels, the apparent path's
ring now sits on 2026 ED138 and holds still, and the path runs through the body, where the ring
jumped between frames and drifted off it.

- Date: 2026-11-20
- PR: [#355](https://github.com/celestiary/web/pull/355)
- Issue: [#340](https://github.com/celestiary/web/issues/340)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: none
- Kind: fix
### A link to a body by its name alone opens it

A link such as celestiary.org/#earth or #moon stayed on the loading screen. It now opens on that body
like #sun/earth does, as do #earth/moon, #mars and the rest.

- Date: 2026-11-20
- PR: [#348](https://github.com/celestiary/web/pull/348)
- Issue: [#336](https://github.com/celestiary/web/issues/336)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none
- Kind: fix

Behind the scenes: celestiary's own sky inside another app's world, the sky guest
([#350](https://github.com/celestiary/web/pull/350)), first for exo.cafe's abode, and with its shadow drawing
only the metered frames on portal-netgl 0.6.11 ([#351](https://github.com/celestiary/web/pull/351)); and in
Cesium's iframe mode, a late frame's distances read as it drew them ([#352](https://github.com/celestiary/web/pull/352)); and
three.js 0.187, from 0.171 ([#366](https://github.com/celestiary/web/pull/366)).

## October 2026

### Every credit in one small line along the bottom

The data's credits are now one quiet line at the bottom edge, as a map's: Cesium ion's and its
imagery's, OpenStreetMap's and NYC Open Data's while New York's city is drawn, and now ESA Gaia's
for its stars and NASA GIBS's for Earth's clouds and night lights. Each shows as its data comes
into view and fades a few seconds later, leaving the Cesium ion logo, and Bing's credits while its
imagery is up. The info icon at the line's end opens a credits dialog: what's in the scene now and
every source celestiary uses, with what it takes from each, such as how many of Gaia's stars are
loaded and of what types, or how many of Earth's tiles Cesium is drawing. Cesium's *Data
attribution* link opens its list again.

- Date: 2026-10-28
- PR: [#341](https://github.com/celestiary/web/pull/341)
- Issue: [#279](https://github.com/celestiary/web/issues/279)
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-38.1501,-99.3434,12.104919Mm;t=9792.377067jd;cq=0.3284,-0.0652,-0.0081,0.9423;fov=45deg;s=alpoGF;time:pause)

### Rubin's pixel on the sky

A new switch in the Rubin Observatory app, *Rubin's pixel*, draws what the camera can tell apart at
2026 ED138: a blunt square one of its 0.2″ pixels across, and a fainter outline at the 0.7″ it
resolves through the air, at their size on your screen. At the pixel limit the object's disc is a
point well inside one pixel; wider, the marker fades so it never claims more than the camera has.

- Date: 2026-10-28
- PR: [#346](https://github.com/celestiary/web/pull/346)
- Issue: [#339](https://github.com/celestiary/web/issues/339)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: none
- Kind: feature

### Zoom within Rubin's optics

While the Rubin Observatory app runs, the field-of-view keys (`,` and `.`) zoom from the camera's
3.5° field down to where one of its 0.2″ pixels is a pixel on your screen, and stop there. The app
shows the field, the magnification and the size of Rubin's pixel on screen, and says when you're at
either end. A switch, *Rubin's optics*, turns the limit off.

- Date: 2026-10-28
- PR: [#342](https://github.com/celestiary/web/pull/342)
- Issue: [#337](https://github.com/celestiary/web/issues/337)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: none
- Kind: feature
### A distant body stays a point where its mesh would break up

Zoomed far in on a body tens of astronomical units away, such as 2026 ED138 from the Rubin Observatory's
seat, its disc blinked, drew as a crescent or vanished as time ran: the graphics card can't place a
mesh that small against its distance. Past 4 million radii away a body now stays a point at any
field of view, steady from frame to frame. Pluto seen from Earth is one at every zoom too.

- Date: 2026-10-28
- PR: [#343](https://github.com/celestiary/web/pull/343)
- Issue: [#338](https://github.com/celestiary/web/issues/338)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
### Earth's detailed surface keeps its shape after the window changes size

Up close, Earth's detailed surface (and the Moon's and Mars's) was drawn at the window's size when
the page opened. After the window changed size, the widgets dock opened or the browser's developer
tools appeared, it came out stretched or squashed, its horizon off the atmosphere's edge, until a
reload. Now it follows the window.

- Date: 2026-10-28
- PR: [#335](https://github.com/celestiary/web/pull/335)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: none
- Kind: fix

### Places found again on the homepage's search

Typing a place on the homepage, "rubin" for the Rubin Observatory or the Moon's crater Rubin, lost
the places a second after showing them, as the search's first loads landed. They stay now. And the
search finds an app's view: "Watch 2026 ED138 from the Rubin Observatory" opens the app on the
night.

- Date: 2026-10-28
- PR: [#320](https://github.com/celestiary/web/pull/320)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: none
- Kind: fix

### Earth's clouds can be switched off

The `I` key (Celestia's `i`) and a new *Clouds* switch in Earth's atmosphere section hide the
clouds, for a night's sky the day's weather would cover. A link remembers it.

- Date: 2026-10-28
- PR: [#320](https://github.com/celestiary/web/pull/320)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Rubin's dwarf planet candidate, and the telescope that found it

2026 ED138, the first dwarf planet candidate in the Rubin Observatory's images, is in the Sun's
system on JPL's orbit: about 1,000 km across, 46 au from the Sun, beyond Pluto. A new app in the
widgets drawer puts the Rubin Observatory on Cerro Pachón, with NOIRLab's model of the Simonyi
Survey Telescope following the object through a night of the discovery run, watched from an
astronomer's seat on the telescope that rides its pointing and tracks the object with it (zoom the
field of view into the sky it sees), and draws the object's path on the sky over those months: 2° of
retrograde that is the Earth's own motion reflected, not the orbit. A switch takes the dome and the
building away to see the telescope turn.

- Date: 2026-10-28
- PR: [#320](https://github.com/celestiary/web/pull/320)
- Epic: [#321](https://github.com/celestiary/web/issues/321) The Rubin Observatory and 2026 ED138
- Permalink: [Open this view](https://celestiary.org/#sun/ed138)
- Featured: yes

### Starlink drawn once with its overlay and the satellites both on

With the Starlink overlay (`S`) and Earth's satellites both on, each Starlink was drawn twice, as a
dot in its shell's colour and again as a blue satellite dot. Now the overlay draws it, once, and its
name, if it has one, sits on that dot. Iridium is the same with its overlay (`I`). Turning the overlay
off brings the satellites' own dots back.

- Date: 2026-10-26
- PR: [#308](https://github.com/celestiary/web/pull/308)
- Issue: [#50](https://github.com/celestiary/web/issues/50)
- Epic: [#114](https://github.com/celestiary/web/issues/114) Solar-system populations: asteroids, comets, satellites
- Permalink: none
- Kind: fix

### Star names only for the stars you can see, and names sized by how near they are

A star's name now shows only while the star itself can be seen: under a city's sky just the few
brightest, in daylight none, at a dark site many more. Every named star can be named, not only the
few hundred before, and where names would crowd, the brighter star's shows. Names now have sizes:
a bright star's, a near planet's or moon's and a nearby city's are larger and brighter, the faint and
far ones smaller and dimmer, so what's near or prominent reads first.

- Date: 2026-10-24
- Featured: yes
- PR: [#302](https://github.com/celestiary/web/pull/302)
- Permalink: [Open this view](https://celestiary.org/#sun/earth@40.5159,-74.0352,-30m;t=9793.733225jd;cq=-0.4268,0.4502,0.2162,-0.7539;fov=45deg;s=apoLF;time:pause;info:closed)

### Satellites' names by distance: the near ones larger and brighter

Each satellite's name is now sized and dimmed by how far it is from you, from the nearest name in
view, at full size and brightness, to the farthest, smaller and a little dimmer. Where two names
would touch, the nearer one shows. You can see which side of the Starlink shell a name is on, and the
smaller far names leave more room: from outside the shell, 45 of 300 show where 39 did.

- Date: 2026-10-24
- PR: [#299](https://github.com/celestiary/web/pull/299)
- Issue: [#50](https://github.com/celestiary/web/issues/50)
- Epic: [#114](https://github.com/celestiary/web/issues/114) Solar-system populations: asteroids, comets, satellites
- Permalink: [Open this view](https://celestiary.org/#sun/earth@2.3217,30.6675,15.963766Mm;t=9792.863603jd;cq=-0.0436,-0.6266,-0.0542,0.7762;fov=45deg;s=F;time:pause;info:closed;pop:earth=starlink,earth.labels=300)

### Earth's clouds fade in rather than popping in

On a first visit to Earth the day's clouds, built from NASA's satellite pictures as you arrive, used
to appear all at once some seconds after the planet was on screen. They now fade in over a little
more than a second, close up too. A view that opens on Earth still shows them from the start.

- Date: 2026-10-24
- PR: [#300](https://github.com/celestiary/web/pull/300)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: none
- Kind: fix

### The homepage's Earth is Earth right now

The Earth card on the homepage now opens on Earth as it is at that moment, over the Pacific and South
America, lit as the hour has it and under the latest day's clouds, rather than on a fixed day in
October. It arrives without star, planet or galaxy names. The Gaia card's view is now about the Sun,
so zooming out from it goes round the Sun rather than round an Earth too small to see.

- Date: 2026-10-24
- PR: [#300](https://github.com/celestiary/web/pull/300)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-38.1501,-99.3434,12.104919Mm;t=now;cq=0.3284,-0.0652,-0.0081,0.9423;fov=45deg;s=alpoGF)
- Image: ![Earth over the Pacific, South America at its edge](public/images/home/earth.webp)
- Kind: fix

### The exposure adjusts twice as fast

Moving between bright and dark views, the exposure now settles in about half the time: from the Sun's
glare to a dark starfield, within a stop in about two seconds rather than four. It was closer to the
eye's own pace, but slow for finding your way around.

- Date: 2026-10-24
- PR: [#300](https://github.com/celestiary/web/pull/300)
- Epic: [#236](https://github.com/celestiary/web/issues/236) An optics model: the instrument between the sky and the screen
- Permalink: none

### No more loading screen stuck after an update

If you had celestiary open and it was updated in the minutes before you reloaded, the loading
screen could sit there for up to ten minutes, however often you reloaded. Now the page fetches the
new version and reloads once by itself. If that still doesn't load it, the page says so instead of
spinning.

- Date: 2026-10-24
- PR: [#290](https://github.com/celestiary/web/pull/290)
- Permalink: none
- Kind: fix

### One bar of controls at the bottom of your phone

On a phone, the buttons that used to stack down the right of the screen are now one bar along the
bottom: the time (it shows the clock, or how fast time is running), map layers near Earth, the AR sky
view, apps and a More button for settings. Each opens just above the bar, and the panel about what
you're looking at sits on top of it, so nothing covers anything else.

- Date: 2026-10-24
- PR: [#289](https://github.com/celestiary/web/pull/289)
- Issue: [#279](https://github.com/celestiary/web/issues/279)
- Permalink: [Open this view](https://celestiary.org/#sun/earth)

### Dragging no longer changes what it does as you zoom in

Close to a planet, dragging used to switch by itself from turning round the planet to looking
around in place, with nothing to show it had. Now a drag does what the drag-mode switch says until
you change it: it turns round a body you go to, and looks around once you land.

- Date: 2026-10-24
- Kind: fix
- PR: [#289](https://github.com/celestiary/web/pull/289)
- Permalink: [Open this view](https://celestiary.org/#sun/earth)

### No more speckled blue bands in the night air over ground below sea level

Standing on Earth's ground where it lies below the globe's mean shape (Manhattan, the Netherlands, the
Dead Sea), at night the air in front of the ground and the buildings no longer lets the Sun's light
through in speckled blue bands.

- Date: 2026-10-24
- PR: [#287](https://github.com/celestiary/web/pull/287)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: none
- Kind: fix

### The night sky stays dark on the shore

On some of Earth's ground the night sky turned the orange of a sunset: at the water's edge in New
York, or at the Dead Sea. The ground there lies a little below the height the app takes as Earth's
surface, and from under that surface the Sun counted as visible at midnight, so its glare lit the
sky. The Sun is now hidden whenever it's below the horizon, and the night sky is dark with its
stars.

- Date: 2026-10-24
- Kind: fix
- PR: [#298](https://github.com/celestiary/web/pull/298)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@40.5159,-74.0352,-30m;t=9793.733225jd;cq=-0.4268,0.4502,0.2162,-0.7539;fov=45deg;s=alpoLF;time:pause,rate=-4096;info:closed)

### Starlink, Iridium's crosslinks and the Deep Space Network's live links

Three networks you can now turn on round Earth, in Settings under Networks: the whole Starlink
constellation coloured by its shells; Iridium's 66 satellites in their six polar planes, with the
links between them coming and going as they move; and NASA's Deep Space Network, its dishes in
California, Spain and Australia with live beams out to the spacecraft they're talking to right
now, out to Voyager 1, 172 AU away. Uplinks are orange, downlinks blue.

- Date: 2026-10-23
- PR: [#294](https://github.com/celestiary/web/pull/294)
- Issue: [#50](https://github.com/celestiary/web/issues/50)
- Epic: [#114](https://github.com/celestiary/web/issues/114) Solar-system populations: asteroids, comets, satellites
- Permalink: [Open this view](https://celestiary.org/#sun/earth@17.7323,14.5345,19.62899Mm;t=9792.2086jd;cq=-0.2991,0.3157,0.1056,0.8943;fov=45deg;s=SIF)
- Featured: yes

### New York in 3D: Manhattan's streets and towers on Earth

Come down over New York, within a few tens of kilometres of Manhattan and under 30 km up, open the
layers button at the top right and switch on *New York (3D city)*. Slop New York, a 3D model of
Manhattan's buildings, streets, parks and piers, builds in a few seconds and stands at its place on the
globe, lit by the same Sun at the simulation's time and hazed by the same air. It stays off until you
switch it on, since it's a big download (about 140 MB), and a link you share keeps it on. Its lights
don't show at night yet.

- Date: 2026-10-23
- PR: [#287](https://github.com/celestiary/web/pull/287)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@40.5025,-74.0298,780m;t=9792.377067jd;cq=0.2348,-0.1201,-0.2007,0.9435;fov=45deg;time:pause;layers:nyc)
- Featured: yes

### All of Starlink joins the satellites, with a search, and you choose which to see

All 11,116 Starlink satellites can now show round Earth, with a slider for how many, the first by
serial number, from one to all; and Iridium's 80 in their polar planes. In Earth's panel, the
Satellites section has a search that finds Earth's satellites alone, a switch for each kind
(Starlink, Iridium, navigation, weather, the space stations...) and a slider for how many names to
show. The names hold still as the satellites move, those behind Earth no longer crowd out those in
front, and selecting one keeps its one name. A link keeps what you chose.

- Date: 2026-10-23
- Featured: yes
- PR: [#292](https://github.com/celestiary/web/pull/292)
- Issue: [#50](https://github.com/celestiary/web/issues/50)
- Epic: [#114](https://github.com/celestiary/web/issues/114) Solar-system populations: asteroids, comets, satellites
- Permalink: [Open this view](https://celestiary.org/#sun/earth@2.3217,30.6675,15.963766Mm;t=9792.863603jd;cq=-0.0436,-0.6266,-0.0542,0.7762;fov=45deg;s=F;info:open=population;pop:earth=starlink,earth.labels=300,earth.starlink=11116)

### The slow way to the Moon, by way of the Sun

The Earth's and the Moon's Craft sections now have a *ballistic lunar transfer*: the low-energy route
NASA's GRAIL and CAPSTONE took. The craft goes out about four times the Moon's distance, where the Sun's
pull bends its orbit round, and falls back three to four months later to meet the Moon almost at rest,
needing far less fuel to stop there than a direct flight. Switch it on and the app flies the first one
leaving from the clock's date, drawn with the craft where it is on that day.

- Date: 2026-10-23
- PR: [#295](https://github.com/celestiary/web/pull/295)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Epic: [#119](https://github.com/celestiary/web/issues/119) Flight simulation
- Permalink: [Open this view](https://celestiary.org/#sun/earth/moon@86.7618,-11.4024,5.238672Gm;t=9833.335118jd;cq=-0.1126,0.6981,0.6981,0.1126;fov=45deg;s=alF;time:pause;craft:blt=9791.5)

### The James Webb Space Telescope, where it really is

Webb is now in the sky beside the Earth, drawn with NASA's own 3D model at its real size and lit by
the Sun, its sunshield turned toward it. It follows JPL's record of its path, from 41 minutes after
launch on Christmas Day 2021, out to its orbit around the Sun–Earth L2 point 1.5 million km beyond the
Earth, and on along its planned path to October 2031. Search for "JWST" to fly there, zoom in to a few
metres and orbit it; from behind its sunshield it eclipses the Sun. Outside those dates it isn't shown.

- Date: 2026-10-23
- PR: [#288](https://github.com/celestiary/web/pull/288)
- Issue: [#25](https://github.com/celestiary/web/issues/25)
- Epic: [#120](https://github.com/celestiary/web/issues/120) Missions and models
- Permalink: [Open this view](https://celestiary.org/#sun/earth/webb)

### The Moon's frozen orbits: the few low orbits that last

With the Moon selected, the orbits spacecraft use near it are drawn around it. Low lunar orbit is a
thin shell. The four "frozen" inclinations, 27°, 50°, 76° and 86°, are where the pulls of the Moon's
lumpy mass concentrations average out, so an orbit lasts for years. Also drawn are the Lunar
Reconnaissance Orbiter's two orbits and a 30-hour elliptical frozen orbit that hangs over the south
pole. The info panel explains why most low lunar orbits crash within weeks or months.

- Date: 2026-10-23
- PR: [#285](https://github.com/celestiary/web/pull/285)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Permalink: [Open this view](https://celestiary.org/#sun/earth/moon@16.3925,115.3122,4.2619Mm;t=9791jd;cq=-0.1519,0.1194,0.0086,0.9811;fov=45deg;s=F;time:pause)
- Featured: yes

### Fly a spacecraft to the Moon

The Earth's and the Moon's panels now have a Craft section: switch on *transfer to the Moon* and a
spacecraft leaves a low orbit round the Earth that day, burns once, and coasts four and a half days to
pass 100 km over the Moon. Its path is drawn with the craft where it is at the clock's time, and the
panel gives its burn, how long it takes and what it would cost to stop at the Moon. Behind it is a new
flight simulator: the craft is pulled by the Earth, the Moon and the Sun where the app draws them, and
it flies a real spacecraft, NASA's TESS, to within a few hundred metres of where it really went.

- Date: 2026-10-23
- PR: [#293](https://github.com/celestiary/web/pull/293)
- Issue: [#11](https://github.com/celestiary/web/issues/11)
- Epic: [#119](https://github.com/celestiary/web/issues/119) Flight simulation
- Permalink: [Open this view](https://celestiary.org/#sun/earth/moon@61.929,-24.8021,497.959344Mm;t=9794jd;cq=-0.6681,-0.2315,-0.2315,0.6681;fov=45deg;s=alF;time:pause;craft:tli=9791.5)
- Featured: yes

### The tubes that lead on and off halo orbits

Switch on a halo or Lyapunov orbit around a Lagrange point, then its *Manifolds*, and you see
the paths a spacecraft can drift along onto that orbit (green) or off it (red) without firing its
engines. Together they form tubes that reach from the orbit toward the planet or moon at either end.
Low-energy missions to the Moon and to the Sun–Earth Lagrange points follow these tubes. This works for
every pair of bodies; around the Moon, Gateway's orbit gets none, because it is almost stable.

- Date: 2026-10-23
- PR: [#284](https://github.com/celestiary/web/pull/284)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Permalink: [Open this view](https://celestiary.org/#sun/earth/moon@83.3877,58.4439,342.261098Mm;t=9791.8393jd;cq=-0.6779,-0.0549,-0.0248,0.7327;fov=45deg;s=F;periodic:manifolds,moon=l1l+l2l)
### Satellites round Earth: the ISS, GPS, the geostationary ring

Near Earth, with the orbits on, about 450 real satellites now circle it where they are on the date:
the space stations, Hubble, every navigation satellite, weather satellites, the Molniya satellites on
their long northern loops and a sample of the geostationary ring. Search for one ("ISS",
"Tiangong", "Hubble", a NORAD number) to target it and see its orbit and how old its elements are,
then go to it to ride along 300 km away.

- Date: 2026-10-23
- PR: [#286](https://github.com/celestiary/web/pull/286)
- Issue: [#50](https://github.com/celestiary/web/issues/50)
- Epic: [#114](https://github.com/celestiary/web/issues/114) Solar-system populations: asteroids, comets, satellites
- Permalink: [Open this view](https://celestiary.org/#sat:25544@-23.1092,93.6224,184.75929Mm;t=9791.8729jd;cq=0,-0.0829,0,0.9966;fov=45deg;s=F)
- Featured: yes

### Settings and About open without the page blinking

Opening Settings or About, bottom left, used to blank the whole page for a moment before the dialog
appeared, and closing it did the same. The dialogs now open and close over the scene with no blink.

- Date: 2026-10-23
- PR: [#282](https://github.com/celestiary/web/pull/282)
- Permalink: [Open this view](https://celestiary.org/#sun/earth)
- Kind: fix

### A tidier info panel, and a sheet you can pull up on your phone

The panel beside a planet, moon or star now starts with its name, what it is and how far out it
orbits, then the few numbers you'd ask first: its size, its day, its year. Everything else (its orbit's
elements, its mass and gravity, the space around it, its atmosphere) waits in sections you open
when you want them, and nothing in the scene shows through. On a phone the panel is a sheet at the
bottom of the screen: pull it up for more, push it down to see the sky. Cesium's credits shrink to
its logo a few seconds after Earth's close-up surface comes into view (tap the logo to read them),
and leave the screen while you look up at the sky.

- Date: 2026-10-23
- PR: [#280](https://github.com/celestiary/web/pull/280)
- Issue: [#279](https://github.com/celestiary/web/issues/279)
- Permalink: [Open this view](https://celestiary.org/#sun/earth)

### Halo orbits, Gateway's NRHO and the spirographs of three-body space

The orbits spacecraft fly around Lagrange points can now be drawn. Open a planet's or moon's info
panel, and under *space around* switch on its halo, Lyapunov and distant retrograde orbits, or around
the Moon the near-rectilinear halo orbit that NASA's Gateway station is planned for. They are drawn
moving with the pair of bodies, where their shapes make sense, or fixed in space, where they trace the
spirograph loops seen from Earth. Where NASA/JPL's catalogue of these orbits covers the pair (the Earth
and Moon, the Sun and Earth or Mars, Phobos, Europa, Titan), the orbits drawn are JPL's own.

- Date: 2026-10-23
- PR: [#283](https://github.com/celestiary/web/pull/283)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Permalink: [Open this view](https://celestiary.org/#sun/earth/moon)

### Earth's orbital neighbourhoods: LEO, GPS, Molniya and the edge of cislunar space

With Earth selected, the regions satellites use are drawn around it: low and medium Earth orbit as
faint shells, GPS's six orbital planes, the long Molniya and Tundra loops over the north, the graveyard
just above the geostationary ring, and a sun-synchronous orbit that rides the line between day and
night as the Earth goes round the Sun. Further out, outlines mark where the Moon's pull starts to
matter and where cislunar space ends. Mars shows its own sun-synchronous orbit.

- Date: 2026-10-23
- PR: [#278](https://github.com/celestiary/web/pull/278)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Permalink: [Open this view](https://celestiary.org/#sun/earth)

### Lagrange points, Hill spheres and stationary orbits around every planet and moon

Pick a planet or moon and the points where a spacecraft can hold station with it show up around it:
its five Lagrange points with the body it orbits (JWST's Sun–Earth L2, the Moon's L1 and L2), the
edge of the space its gravity rules, and the orbit that keeps pace with its turning, like Earth's
geostationary ring. They follow the real orbits as they move. The info panel's new *space around* list
gives their distances, and says why the Moon, Mercury and Venus can't have a stationary orbit.

- Date: 2026-10-23
- PR: [#276](https://github.com/celestiary/web/pull/276)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Permalink: [Open this view](https://celestiary.org/#sun/earth)

### Earth's night side stays dark while its terrain loads

Close to Earth, until the detailed terrain arrives (or for good, when it can't load), Earth's night
side used to show the daytime surface, dimly, under the city lights, and the city lights looked dimmer
for it. The night side is now dark there, as it is once the terrain is in. This is the first fix we
make to Cesium, the engine behind Earth's close-up surface, in our own copy of it, and we're offering
it to Cesium's authors too.

- Date: 2026-10-22
- Kind: fix
- PR: [#275](https://github.com/celestiary/web/pull/275)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: none

### See an orbit's six elements on the orbit itself

A body's info panel now lists its orbit's six elements as they are right now: its size and shape, the
tilt and turn of its plane, where it comes closest, and where it is along the way. Click any of them
to light them on the orbit in space, drawn as the textbooks draw it: the two planes, the line where
they cross, each angle an arc with an arrow. They stay on as you go to other planets and moons, so
you can compare how Earth's and Venus's orbits line up, and a link keeps them and the panel as you
left it. The orbit drawn is the one the body is on at that moment, so it meets the body however
close you zoom. The guide's orbit page works again, and the panel's masses and units are fixed.

- Date: 2026-10-21
- PR: [#274](https://github.com/celestiary/web/pull/274)
- Issue: [#272](https://github.com/celestiary/web/issues/272)
- Permalink: [Open this view](https://celestiary.org/#sun/pluto)

### What's new shows the highlights, and filters by features and fixes

What's new on the homepage now opens on the featured updates: the changes most worth a look, each
with its view. A filter bar above the list has "Featured only", which you can turn off for every
update, and "Features" and "Fixes", which you can turn on and off to find one or the other; the
count beside it follows. celestiary remembers your choice. When a featured update has been
announced on X or Facebook, small icons beside its links open the post. The "new" count counts the
featured updates, and the changelog tour follows the filter.

- Date: 2026-10-21
- PR: [#270](https://github.com/celestiary/web/pull/270)
- Issue: [#247](https://github.com/celestiary/web/issues/247)
- Epic: [#244](https://github.com/celestiary/web/issues/244) What's new: a changelog, in the app, and as posts
- Permalink: none

### The stars arrive first and faster: the naked-eye sky in a tenth of the download

The star catalogue, 107,000 stars, was the biggest thing the first screen waited for: one 1.8 MB
download. Now the sky you can see with the naked eye, about 8,900 stars and every star with a name,
comes first in 157 KB, and the rest stream in once the scene is showing, the part of the sky you are
looking at first, fading in over a couple of seconds rather than popping on. The homepage's first
screen downloads 925 KB instead of 2.6 MB. Names, search, picking, star labels and the constellations
work from the start, a link to a faint star opens as soon as its part of the catalogue is in, and the
sky looks the same once it is. Gaia's stars fade in the same way as you fly among them.

- Date: 2026-10-20
- PR: [#271](https://github.com/celestiary/web/pull/271)
- Issue: [#259](https://github.com/celestiary/web/issues/259)
- Epic: [#256](https://github.com/celestiary/web/issues/256) Leaner first load
- Permalink: none

### Flights from the homepage start where you can see them

Choosing a scene on the homepage, a search result there or a What's new entry now fades the homepage
away first, with the scene behind it holding still, and only then sets off. When the scene is at a
different date, the date changes during the trip, at a moment when nothing on screen would show it,
so the trip runs without going dark. The flight begins gently over a second and a half, so you can
see which way you're going, before the fast part of the trip and the arrival.

- Date: 2026-10-20
- PR: [#268](https://github.com/celestiary/web/pull/268)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### The first screen loads faster: the rest waits until you need it

Celestiary used to download the place names of 24 worlds, 175 galaxies and this changelog before
showing anything, and the planets and moons as 31 separate files. Now the planets and moons come in
one file, a world's place names when you fly close to it or open a link to one of its places, the
galaxies when you search, follow a link to one or look deep enough for one to show, and the
changelog when you open What's new. The homepage makes 30 requests instead of 86, and nothing looks different.

- Date: 2026-10-15
- PR: [#267](https://github.com/celestiary/web/pull/267)
- Issue: [#258](https://github.com/celestiary/web/issues/258)
- Epic: [#256](https://github.com/celestiary/web/issues/256) Leaner first load
- Permalink: none

### Earth loads faster: each picture is downloaded once

Opening Earth, or a link to it, used to download the month's 4096-pixel Blue Marble map three times,
once each for the surface, the clouds and the close-up layer, and the 1.4 MB backup cloud picture came
with every view though the day's satellite clouds replace it. Now the map is downloaded once and
shared, and the backup picture is fetched only where the satellites saw nothing, mostly the polar
night, and then as a 128 KB copy. Earth looks the same.

- Date: 2026-10-14
- PR: [#265](https://github.com/celestiary/web/pull/265)
- Issue: [#260](https://github.com/celestiary/web/issues/260)
- Epic: [#256](https://github.com/celestiary/web/issues/256) Leaner first load
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-38.1501,-99.3434,12.104919Mm;t=9781.4376jd;cq=0.1302,-0.0725,0.0095,0.9888;fov=45deg;s=alpoF)

### The first screen loads faster: the planets' tables come after it

Celestiary now loads about 2.6 MB less before the first screen: the tables that place the planets were
most of the app's code, and they now load right after the scene appears. The code on the first load is
668 KB compressed instead of 2 MB. For the second or two until they are in, the planets are drawn from
approximate orbits, within a quarter of a degree of where they should be, and then glide to their exact
places over a second and a half, so nothing jumps.

- Date: 2026-10-14
- PR: [#263](https://github.com/celestiary/web/pull/263)
- Issue: [#257](https://github.com/celestiary/web/issues/257)
- Epic: [#256](https://github.com/celestiary/web/issues/256) Leaner first load
- Permalink: none

### Celestiary has its own address: celestiary.org

Celestiary now lives at celestiary.org. Links to the old celestiary.github.io address, including
links to a scene, keep working: they go to the same place at the new one.

- Date: 2026-10-14
- Featured: yes
- PR: [#254](https://github.com/celestiary/web/pull/254)
- Epic: [#244](https://github.com/celestiary/web/issues/244) What's new: a changelog, in the app, and as posts
- Permalink: none

### Earth's clouds without a seam at the date line

Earth's daily clouds no longer show a hard vertical edge across the Pacific at 180°. The day's cloud
map was cut there between satellite passes a day apart, so the clouds on each side didn't match. The
20° east of the date line now blend into the clouds from the day before, which were seen at the same
time as the other side of the cut. The map still appears as soon as the day has loaded, and the blend
follows a moment later.

- Date: 2026-10-14
- Kind: fix
- PR: [#252](https://github.com/celestiary/web/pull/252)
- Issue: [#251](https://github.com/celestiary/web/issues/251)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-10,180,15.310824Mm;t=9779.5417jd;cq=-0.0283,-0.4559,-0.0145,0.8895;fov=45deg;s=F)

### What's new on the homepage, and a tour of it

The homepage has a What's new button that opens the latest changes, each with its date and a few
words on what you can now see or do. An entry with a view flies there as the homepage's cards do, and
a small count on the button shows what has come since your last visit. A tour plays the entries that
have a view one after another, a caption under each: start it from the panel, or open
`#;news:tour` at the site's address. Space pauses it, the arrow keys skip, Esc stops it, and it
cuts between views instead of flying when your device asks for less motion.

- Date: 2026-10-14
- PR: [#253](https://github.com/celestiary/web/pull/253)
- Issue: [#246](https://github.com/celestiary/web/issues/246)
- Epic: [#244](https://github.com/celestiary/web/issues/244) What's new: a changelog, in the app, and as posts
- Permalink: none

### The homepage tour flies into Earth's shadow to see the city lights

The homepage's tour now passes over the evening's edge of daylight into Earth's shadow, where the
Sun is hidden behind Earth and the air glows as a thin ring round it. It waits there while your eyes
adjust, and the city lights come up. It picks whichever lit-up region is near midnight when you
visit: Europe, India, East Asia or the Americas, or the nearest lit coast when midnight is over the
Pacific. While the page loads, a little Moon now turns through its phases under the title.

- Date: 2026-10-13
- Featured: yes
- PR: [#249](https://github.com/celestiary/web/pull/249)
- Issue: [#241](https://github.com/celestiary/web/issues/241)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Earth's clouds without a seam down the Atlantic

Earth's daily clouds no longer show a hard edge along 36° W. Each day's cloud map now appears all at
once when it has loaded, and a day the satellites haven't finished covering waits for the latest
complete one, so neighbouring pieces of the map always come from the same day.

- Date: 2026-10-13
- Kind: fix
- PR: [#250](https://github.com/celestiary/web/pull/250)
- Issue: [#243](https://github.com/celestiary/web/issues/243)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: none

### A homepage at celestiary's address

Open celestiary with nothing after the address and you get a homepage: the title, a search box and
four scene cards over a slow tour of the live scene. The cards are tonight's sky from where you are,
Earth at dusk, the Moon hiding Jupiter and Gaia's stars, and each flies to its view. Esc or a click
on the scene leaves the homepage, and Back returns to it.

- Date: 2026-10-13
- Featured: yes
- PR: [#242](https://github.com/celestiary/web/pull/242)
- Issue: [#241](https://github.com/celestiary/web/issues/241)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none
- Image: ![The homepage's Earth card: dusk reaching South America](public/images/home/earth.webp)

### A calmer first load, and overlays that fade

The page opens in your light or dark theme and dims to black, then brings in the title, the scene,
and the orbits, labels and controls one after another. Orbits, labels, grids and the controls now
fade in and out when you toggle them. A link that hides the controls loads with no text at all.

- Date: 2026-10-11
- PR: [#239](https://github.com/celestiary/web/pull/239), [#240](https://github.com/celestiary/web/pull/240)
- Issue: [#238](https://github.com/celestiary/web/issues/238)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Stars drawn as the eye sees a point of light

A bright star now has a white core and a halo that grow with its light, by the published function
for how the eye scatters light. Sirius is about 9 px wide on a 1080 px screen, and a star ten times
brighter is about twice as wide. Raising the star limit with `]` no longer turns every bright star
into the same disc, and the Sun's glare is now drawn from any distance.

- Date: 2026-10-11
- PR: [#237](https://github.com/celestiary/web/pull/237)
- Issue: [#235](https://github.com/celestiary/web/issues/235)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### The Sun has sunspots, a corona and eclipses

The Sun now follows the date: sunspots from the observed record (1997 to today, then the forecast),
prominences and flares, a corona that changes with the cycle, and the solar wind. When the Moon
covers it you get a total eclipse. The link is Dallas at mid-totality on 8 April 2024.

- Date: 2026-10-11
- Featured: yes
- PR: [#227](https://github.com/celestiary/web/pull/227)
- Issue: [#167](https://github.com/celestiary/web/issues/167), [#168](https://github.com/celestiary/web/issues/168)
- Epic: [#164](https://github.com/celestiary/web/issues/164) Stars up close: a dynamic Sun, and every star from its physical parameters
- Permalink: [Open this view](https://celestiary.org/#sun/earth@32.78,-96.8009,200m;t=8864.2801jd;cq=0,-0.5777,0,0.8162;fov=3deg;s=lpoxF;time:pause)

### Clouds you can fly into

From about 30 km down, Earth's flat cloud layer gives way to ray-marched clouds with depth, seeded
from the day's NASA satellite picture and tallest where the clouds are thickest. The link looks
straight down from 12 km over the Gulf of Mexico on 28 August 2005, the day before Hurricane
Katrina's landfall.

- Date: 2026-10-11
- Featured: yes
- PR: [#225](https://github.com/celestiary/web/pull/225)
- Issue: [#169](https://github.com/celestiary/web/issues/169)
- Epic: [#111](https://github.com/celestiary/web/issues/111) Distinctive appearances: Sun, gas giants, rings, auroras
- Permalink: [Open this view](https://celestiary.org/#sun/earth@25,-88,12km;t=2066.4167jd;cq=-0.3707,-0.4287,-0.0058,0.8239;fov=45deg;s=alpoU)

### A million of Gaia's stars

Gaia's brightest stars, down to magnitude 10.8, are in: 925,686 added to the bundled Hipparcos
catalogue. They load in tiles as you look, brightest first, and move with the date. About a hundred
naked-eye stars the old catalogue left out now show too.

- Date: 2026-10-11
- Featured: yes
- PR: [#224](https://github.com/celestiary/web/pull/224)
- Issue: [#98](https://github.com/celestiary/web/issues/98)
- Epic: [#116](https://github.com/celestiary/web/issues/116) Milky Way: realistic structure, a million Gaia stars, and galactic dynamics
- Permalink: [Open this view](https://celestiary.org/#sun@27.7228,47.4569,30373373.135557Tm;t=9779.5692jd;cq=-0.436,0.7975,0.0666,0.4116;fov=45deg;ev=1.33;s=alovTF)
- Image: ![Gaia's stars and the Milky Way from 3,200 light-years out](public/images/home/gaia.webp)

### 175 galaxies you can fly to

SPARC's 175 disc galaxies are drawn from their published size, distance, tilt and rotation, on the
same light model as the Milky Way. Search one by name and fly there. A galaxy's panel plots its
rotation curve against the one its visible matter would give.

- Date: 2026-10-10
- Featured: yes
- PR: [#223](https://github.com/celestiary/web/pull/223)
- Issue: [#221](https://github.com/celestiary/web/issues/221)
- Epic: [#117](https://github.com/celestiary/web/issues/117) Deep-sky objects: nebulae, galaxies, Sgr A*
- Permalink: [Open this view](https://celestiary.org/#galaxy:ngc2403)

### Place names on 23 bodies, and labels that no longer pile up

Mercury, Venus, the Moon, Mars, 18 moons and Pluto now carry names from the IAU Gazetteer, 8,226
places in all, the largest shown first as you come closer. A label that would touch a more important
one now steps aside, so Jupiter and the Galileans read "Jupiter" and "Callisto", not five names on
top of each other.

- Date: 2026-10-10
- PR: [#226](https://github.com/celestiary/web/pull/226)
- Issue: [#170](https://github.com/celestiary/web/issues/170), [#207](https://github.com/celestiary/web/issues/207)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/jupiter@41.2054,-82.3901,169m;from=sun/earth;t=9774.891jd;cq=0.3372,-0.7003,-0.112,0.6191;fov=0.91deg;s=oL)

### Planets arrive at the right brightness

Going to Mars or Jupiter right after loading (`4`, then `g`) used to arrive dark and take a few
seconds to brighten. The exposure now follows where you are going, so a body arrives at its settled
brightness, and a far body hands over from its dot to its disc without a jump.

- Date: 2026-10-09
- Kind: fix
- PR: [#220](https://github.com/celestiary/web/pull/220)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### `f` makes the camera follow a body along its orbit

Press `f` and the camera rides a body's orbit as time runs, so the planet stays put on screen while
you look around. It turns on when you go to a body, and the link keeps it, so a shared view reloads
still following. The link is Jupiter, followed, with time running at 16,384x.

- Date: 2026-10-09
- Featured: yes
- PR: [#216](https://github.com/celestiary/web/pull/216)
- Issue: [#102](https://github.com/celestiary/web/issues/102)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/jupiter@10.9426,97.5052,388.346569Mm;t=9496.5jd;cq=0.1228,0.4092,0.0818,0.9004;fov=45deg;s=TF;time:rate=16384)

### Right skies on the giants, Titan and Triton

The skies of Jupiter, Saturn, Uranus, Neptune, Titan, Pluto and Triton were dimmed twice for their
distance from the Sun, and looked too dark. They now follow the sunlight they get, and Saturn's
rings are lit on their own scale. The link is Titan's sky from 10,000 km.

- Date: 2026-10-08
- Kind: fix
- PR: [#219](https://github.com/celestiary/web/pull/219)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/saturn/titan@-57.0031,-176.8929,10.304Mm;t=9774.8753jd;cq=0.3726,-0.5552,0.305,0.6782;fov=30deg;s=alpox;time:pause)

### Sunlight falls off as the inverse square

Planets at different distances now keep their true brightness against each other in one frame.
Before, the outer planets were too bright next to Earth, Neptune by almost five stops.

- Date: 2026-10-08
- Kind: fix
- PR: [#214](https://github.com/celestiary/web/pull/214)
- Issue: [#192](https://github.com/celestiary/web/issues/192)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### The Moon lit and shaped like the real Moon

Both Moons, celestiary's own and Cesium's, now share one lunar brightness law: the full Moon is flat
to the limb, and a crescent is no longer about three stops too bright. Crater walls catch the low
Sun along the terminator, from LRO's elevation map, and the dark side shows earthshine. The link is
the Moon hiding Jupiter, seen from Ohio.

- Date: 2026-10-08
- Featured: yes
- PR: [#199](https://github.com/celestiary/web/pull/199), [#203](https://github.com/celestiary/web/pull/203), [#205](https://github.com/celestiary/web/pull/205), [#206](https://github.com/celestiary/web/pull/206)
- Issue: [#192](https://github.com/celestiary/web/issues/192)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/jupiter@41.2054,-82.3901,169m;from=sun/earth;t=9774.891jd;cq=0.3372,-0.7003,-0.112,0.6191;fov=0.91deg;s=oL)
- Image: ![Jupiter and its moons slipping behind the Moon's limb](public/images/home/occultation.webp)

### Stars show at a telescope's field of view

At a narrow field, no star could show at any exposure. A star now keeps its size on screen as you
zoom in, so the faint star beside Jupiter in the occultation view shows once you raise the exposure
about eight stops with `=`.

- Date: 2026-10-08
- Kind: fix
- PR: [#198](https://github.com/celestiary/web/pull/198)
- Issue: [#192](https://github.com/celestiary/web/issues/192)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### Earth's detailed imagery loads only up close

Bing imagery on Earth is requested only when you are low enough to see it, so the Cesium account's
monthly quota lasts. From higher up, Earth shows NASA's Blue Marble. The night side is also no
longer lit on the bare ellipsoid when Cesium's terrain is refused.

- Date: 2026-10-08
- PR: [#202](https://github.com/celestiary/web/pull/202)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: none

### Steering at a telescope's field

Dragging and the pitch keys now turn the view by the same number of screen pixels at every field of
view. At a telescope's 0.07 degrees, one pixel of drag used to swing the scene by about 1,650
pixels.

- Date: 2026-10-07
- Kind: fix
- PR: [#204](https://github.com/celestiary/web/pull/204)
- Issue: [#192](https://github.com/celestiary/web/issues/192)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/jupiter@-22.9814,-92.6859,57.33909Mm;from=sun/earth;t=9776.4277jd;cq=0.0049,0.4289,-0.0023,0.9033;fov=0.07deg)

### Jupiter is smooth at a telescope's field

Seen from Earth's ground at a telescope's field, Jupiter was a disc of black holes and stray pixels,
because the atmosphere pass drew the wrong body's air. It is a smooth disc now.

- Date: 2026-10-07
- Kind: fix
- PR: [#197](https://github.com/celestiary/web/pull/197)
- Issue: [#192](https://github.com/celestiary/web/issues/192)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/jupiter@41.2054,-82.3901,169m;from=sun/earth;t=9774.891jd;cq=0.3372,-0.7003,-0.112,0.6191;fov=0.91deg;s=oL)

### A shared link holds more of your view

A link now holds the clock (paused, or a rate such as 8x), the stars' setting, tracking and the
exact field of view, so a view reloads as it was shared. A star you picked with Look at is the
link's target. The link looks at HIP 46635 from Ohio with the clock paused and the star limit
raised.

- Date: 2026-10-07
- PR: [#201](https://github.com/celestiary/web/pull/201)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#hip:46635@41.2054,-82.3901,169m;from=sun/earth;t=9774.899jd;cq=-0.3242,-0.7247,0.3892,0.467;fov=0.07deg;ev=-1;sm=1.5;s=oLT;time:pause,rate=8)

### Exposure keys, and tracking that keeps your roll

Press `-` and `=` to make the picture darker or brighter by a third of a stop, and `e` to reset it;
the link keeps it as `ev=`. Tracking with `t` no longer squares the camera to the ecliptic, so your
roll holds while the target stays centred. The time keys `j`, `k` and `l` now work while paused.

- Date: 2026-10-07
- PR: [#195](https://github.com/celestiary/web/pull/195)
- Issue: [#192](https://github.com/celestiary/web/issues/192)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Faster near the ground, and a `?perf=1` panel

The Cesium layers skip work they cannot show (the Moon behind Earth, the night lights by day), the
exposure meter reads the screen without stalling it, and the atmosphere over the ground is cheaper.
Add `?perf=1` to the address for a panel of GPU and CPU time per pass. The link is the ground view
used to measure it.

- Date: 2026-10-07
- PR: [#191](https://github.com/celestiary/web/pull/191), [#194](https://github.com/celestiary/web/pull/194), [#196](https://github.com/celestiary/web/pull/196)
- Issue: [#189](https://github.com/celestiary/web/issues/189)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: [Open this view](https://celestiary.org/#sun/earth@25.3376,84.3167,7.502km;t=10054.5173jd;cq=-0.067,0.8548,0.1142,0.5018;fov=45deg)

### Fixed: a flat blue disc when looking toward the Sun

Looking toward the Sun from above Earth's day side, with Earth behind you, a flat saturated blue
disc used to appear where the atmosphere pass found a hit behind the camera. It is gone.

- Date: 2026-10-07
- Kind: fix
- PR: [#193](https://github.com/celestiary/web/pull/193)
- Permalink: none

### Mars's aureole round the Sun

The bright ring of dust-scattered light round the Sun on Mars was 3.5 times too wide and 9 times too
faint at its core. It now has the width and brightness of 1.5 micron dust. The link faces the Sun
from Valles Marineris.

- Date: 2026-10-07
- Kind: fix
- PR: [#190](https://github.com/celestiary/web/pull/190)
- Issue: [#188](https://github.com/celestiary/web/issues/188), [#71](https://github.com/celestiary/web/issues/71)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/mars@-10.7408,-68.893,-658m;t=9770.31455jd;cq=0.6053,-0.7873,-0.0884,0.0771;fov=45deg;s=alpoU)

### The Milky Way's band at night, from inside

From a dark site the band of the Milky Way now shows at the dark-adapted eye's sensitivity, where
the night sky used to be black. It comes from a model of how the eye pools faint light over large
areas.

- Date: 2026-10-07
- PR: [#187](https://github.com/celestiary/web/pull/187)
- Issue: [#186](https://github.com/celestiary/web/issues/186)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### The Milky Way from a published structural model

The galaxy is now its stars' combined light, drawn from published models: the bar at 27 degrees,
four arms as Reid and colleagues measured them, dust lanes, the warp, thin and thick discs, and a
boxy bulge. From outside, it frames itself like a photograph. The link looks at it from about
150,000 light-years out.

- Date: 2026-10-06
- Featured: yes
- PR: [#185](https://github.com/celestiary/web/pull/185)
- Issue: [#99](https://github.com/celestiary/web/issues/99)
- Epic: [#116](https://github.com/celestiary/web/issues/116) Milky Way: realistic structure, a million Gaia stars, and galactic dynamics
- Permalink: [Open this view](https://celestiary.org/#sun@28.1629,-168.012,1411144323.815593Tm;t=9774.7819jd;cq=-0.3859,0.59,0.6319,-0.322;fov=50deg)

### Every star drawn from its own temperature

The Sun's surface is drawn from physics (granulation, spots, bright faculae, limb darkening), and
every catalogue star uses the same renderer with its own temperature, radius, rotation and activity.
Published values are used where they exist, and estimates from the catalogue where they do not.

- Date: 2026-10-06
- PR: [#183](https://github.com/celestiary/web/pull/183), [#184](https://github.com/celestiary/web/pull/184)
- Issue: [#21](https://github.com/celestiary/web/issues/21), [#166](https://github.com/celestiary/web/issues/166)
- Epic: [#164](https://github.com/celestiary/web/issues/164) Stars up close: a dynamic Sun, and every star from its physical parameters
- Permalink: none

### Earth has real clouds again

Earth's clouds come from NASA's daily satellite picture for the simulation date, back to the year
2000, drawn as one shell over both celestiary's Earth and Cesium's. Change the date and the weather
changes. The link is the Gulf of Mexico on 28 August 2005, the day before Katrina's landfall.

- Date: 2026-10-06
- PR: [#182](https://github.com/celestiary/web/pull/182)
- Issue: [#88](https://github.com/celestiary/web/issues/88)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@25,-88,8Mm;t=2066.4167jd;cq=-0.3707,-0.4287,-0.0058,0.8239;fov=45deg;s=alpoU)

### One target, shown everywhere

What you click, search for or travel to is now the one target, and the breadcrumb, the link and the
tracking key all agree on it: Sun, Earth, New York. Reload a link and the same thing is targeted.

- Date: 2026-10-06
- PR: [#181](https://github.com/celestiary/web/pull/181)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Fixed: Earth ran out of memory at a telescope's field

Zoomed far in from Earth's ground, Cesium asked for ever finer terrain tiles on distant ground and
the page ran out of memory. Tile detail is now bounded at narrow fields. The link is the view that
crashed.

- Date: 2026-10-06
- Kind: fix
- PR: [#180](https://github.com/celestiary/web/pull/180)
- Issue: [#176](https://github.com/celestiary/web/issues/176)
- Epic: [#121](https://github.com/celestiary/web/issues/121) Cesium integration: performance and verification
- Permalink: [Open this view](https://celestiary.org/#sun/earth@3.0078,-51.7143,156m;t=9774.7938jd;cq=-0.5616,0.0248,0.7822,-0.2685;fov=0.01deg;s=poL)

### City lights on Cesium's Earth

Cesium's Earth now has city lights on its night side, from NASA's Black Marble, at the same scale as
celestiary's own. The link is Europe at night from 4,000 km.

- Date: 2026-10-06
- PR: [#179](https://github.com/celestiary/web/pull/179)
- Issue: [#93](https://github.com/celestiary/web/issues/93)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@40,9.9942,4Mm;t=9851.4722jd;cq=0.0005,0.9896,0.1439,-0.0037;fov=45deg;s=alpoU)

### The star guide works again

The /guide/star page was broken: its star links went to the app root, and the star was a white disc.
Its links now stay on the page and the star is drawn.

- Date: 2026-10-06
- Kind: fix
- PR: [#178](https://github.com/celestiary/web/pull/178)
- Issue: [#165](https://github.com/celestiary/web/issues/165)
- Epic: [#164](https://github.com/celestiary/web/issues/164) Stars up close: a dynamic Sun, and every star from its physical parameters
- Permalink: none

### Place names show over Cesium's globes

Names on Earth, the Moon and Mars had gone missing whenever Cesium's layer was on. They show again,
and search finds a place under its body. The link is Earth from 12,000 km with the names on.

- Date: 2026-10-06
- Kind: fix
- PR: [#177](https://github.com/celestiary/web/pull/177)
- Issue: [#172](https://github.com/celestiary/web/issues/172)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/earth@15,20.7446,12Mm;t=9233.1234jd;cq=-0.0108,0.9967,-0.0736,0.031;fov=45deg;s=aloU)

### Fixed: white dashes over distant planets

From Earth's ground at a telescope's field, white concentric dashes used to cover Jupiter's disc.
The atmosphere pass no longer draws air over them.

- Date: 2026-10-06
- Kind: fix
- PR: [#174](https://github.com/celestiary/web/pull/174)
- Permalink: [Open this view](https://celestiary.org/#sun/earth@3.0078,-51.7143,156m;t=9774.7938jd;cq=-0.5616,0.0248,0.7822,-0.2685;fov=0.01deg;s=poL)

### Fixed: far stars vanishing on Apple GPUs

On Apple GPUs, stars more than 1,950 light-years from the camera turned black, Alnilam in Orion
among them. They draw at any distance now.

- Date: 2026-10-06
- Kind: fix
- PR: [#162](https://github.com/celestiary/web/pull/162)
- Permalink: none

### The debug axes are gone from the Sun and planets

The axes that showed through at extreme zooms and near the camera's clip plane are no longer drawn.

- Date: 2026-10-06
- Kind: fix
- PR: [#161](https://github.com/celestiary/web/pull/161)
- Permalink: none

### Triton, Janus and Rhea at their real sizes

Triton was ten times too small, Janus ten times too large and Rhea twice too large. Their radii now
follow JPL's values.

- Date: 2026-10-06
- Kind: fix
- PR: [#158](https://github.com/celestiary/web/pull/158)
- Permalink: none

### Exposure that adapts like the eye

Stars, the Milky Way and the Sun's disc are now in physical units, and the exposure is metered from
what is on screen. The day sky hides the stars by its light, twilight and night bring them out,
Mars's low-Sun sky comes up, and the Sun's granulation shows. The exposure eases over about a
second. The link is the Australian outback at civil twilight.

- Date: 2026-10-05
- Featured: yes
- PR: [#153](https://github.com/celestiary/web/pull/153)
- Issue: [#86](https://github.com/celestiary/web/issues/86)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/earth@-25.5,131,3000m;t=10055.4036jd;cq=0.6969,-0.5514,0.452,-0.0775;fov=45deg;s=alpoUL)

### Every body turns by the IAU's rotation model

Every body but Earth now turns by the IAU's pole and prime meridian, within 0.003 degrees of JPL
Horizons. Before, every body except Earth and the Moon turned once a day from an arbitrary meridian.
Moons that keep one face to their planet now do.

- Date: 2026-10-05
- PR: [#149](https://github.com/celestiary/web/pull/149)
- Issue: [#96](https://github.com/celestiary/web/issues/96), [#97](https://github.com/celestiary/web/issues/97)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

### Double-click or double-tap a label to go there

On a phone there is no `g` key. A double click or double tap on a planet's, moon's or star's label
now goes to it, the same way the search's Go button does.

- Date: 2026-10-04
- PR: [#154](https://github.com/celestiary/web/pull/154)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### The scene fits phones and the dock

The scene no longer runs under the widgets dock, and it resizes when a phone turns or its browser
bars come and go. The drawer opens as a sheet on a phone, and touch no longer floods the console
with errors.

- Date: 2026-10-03
- Kind: fix
- PR: [#152](https://github.com/celestiary/web/pull/152)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Search: Go and Look at

The search bar has two actions. Go (the arrow, or Enter) travels to the result. Look at (the
magnifier) targets it and turns the camera to face it without moving, for checking which face of a
body points at you. Narrowing the field of view now draws the body you look at.

- Date: 2026-10-02
- PR: [#151](https://github.com/celestiary/web/pull/151)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### The widgets drawer and its apps are in the link

A link now restores the drawer (open or closed, docked, which app is showing, which are pinned or
running) and each app's settings. The link has the Human expansion app open on a 6-neighbour spread,
halfway along.

- Date: 2026-10-02
- PR: [#150](https://github.com/celestiary/web/pull/150)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun@12.3,-45.6,20.5Tm;t=9771.1jd;cq=0.1,0.2,0.3,0.927;fov=45deg;apps:open,view=expansion;apps.expansion:k=6,run=1,at=0.5,star=71683)

### Human expansion: spread across the stars

A what-if app: humans leave the Sun at half the speed of light and spread from star to star across
the catalogue, drawn as one line per hop. At the defaults every star is reached in 50 hops and about
46,000 years. It is the first app in a new widgets drawer and dock, which can pin and stop apps, and
asterisms and orbits are now drawn as smooth wide lines.

- Date: 2026-10-02
- Featured: yes
- PR: [#146](https://github.com/celestiary/web/pull/146)
- Permalink: none

### Mars's day sky

Mars's sky from the ground was nearly black away from the Sun and white toward it. Multiple
scattering, for every body, and Mars's dust as published give it a sky of scattered light all round.
The link looks up from Valles Marineris.

- Date: 2026-10-02
- Featured: yes
- PR: [#147](https://github.com/celestiary/web/pull/147)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/mars@-10.7408,-68.893,-796m;t=9770.31455jd;cq=-0.5182,0.7149,-0.3829,0.2716;fov=45deg;s=alpoU)

### Standing below a body's datum

You can now stand below a body's reference surface, in Valles Marineris on Mars or at the Dead Sea
on Earth, and see a sky, a horizon and terrain without the black bands and flicker that were there.
The link is Valles Marineris, 232 m up, the Sun low.

- Date: 2026-10-01
- PR: [#145](https://github.com/celestiary/web/pull/145)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/mars@-12.2107,-72.3825,232m;t=9769.68081jd;cq=0.8008,0.2382,-0.3277,0.4411;fov=45deg;s=alpoU)

### Orbit drag slows as you near the ground

Orbit drag (Option+drag, or the orbit mode that auto picks beyond about three radii) used to sweep
32 km of Earth per pixel at 5 km up. It now slows with altitude, so you can move a few kilometres
over the ground.

- Date: 2026-10-01
- PR: [#144](https://github.com/celestiary/web/pull/144)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### One HDR pipeline for all the light

Light is now drawn in physical units into one linear buffer and tone-mapped once, so the sky,
Cesium's Earth and celestiary's own bodies are brightened by the same law. Earth's Cesium layer sits
under celestiary's atmosphere, which hazes Cesium's terrain for its own distance.

- Date: 2026-10-01
- PR: [#141](https://github.com/celestiary/web/pull/141)
- Issue: [#86](https://github.com/celestiary/web/issues/86)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

Behind the scenes: dependency pins ([#148](https://github.com/celestiary/web/pull/148)), a longer
timeout for a slow test ([#156](https://github.com/celestiary/web/pull/156)), no hot-reload errors
in the console on production ([#159](https://github.com/celestiary/web/pull/159)), pre-exposure in
the scene buffer ([#160](https://github.com/celestiary/web/pull/160)), and roadmap, merge-process
and planning notes ([#173](https://github.com/celestiary/web/pull/173),
[#200](https://github.com/celestiary/web/pull/200),
[#215](https://github.com/celestiary/web/pull/215),
[#222](https://github.com/celestiary/web/pull/222)), layer mode's guest drawing its frame once,
not twice ([#305](https://github.com/celestiary/web/pull/305)), its wide lines keeping up with a
moving host camera ([#306](https://github.com/celestiary/web/pull/306)), and keeping their width when
the host's buffer changes size ([#316](https://github.com/celestiary/web/pull/316)).

## September 2026

### Moons show as dots from afar, and hide behind planets

A moon's far point was a dim grey dot, drawn in the wrong colour space and lost among the stars, and
it drew on top of its planet. Moons now show as dots from far away, and a nearer planet's disc hides
them.

- Date: 2026-09-30
- Kind: fix
- PR: [#143](https://github.com/celestiary/web/pull/143)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

### Orbit lines lie on the bodies' real paths

Orbit lines are drawn from the same ephemeris that places each body, so the dots sit on their lines.
Before, each line was a flat ellipse centred on the primary, with no tilt, and fast clock rates left
lines that never finished rebuilding. The clock now stops at the dates the ephemerides hold, 6,000
years either side of 2000.

- Date: 2026-09-30
- Kind: fix
- PR: [#142](https://github.com/celestiary/web/pull/142)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

### Pluto and the moons in their real orbital planes

Pluto and every moon but ours now move on published mean elements, in their real orbital planes,
checked against JPL Horizons. The planets with moons, and Pluto, tilt to their IAU poles, so the
moons' planes and Saturn's rings agree with the drawn equators.

- Date: 2026-09-30
- PR: [#137](https://github.com/celestiary/web/pull/137)
- Issue: [#6](https://github.com/celestiary/web/issues/6)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

### Stars and planets in one frame

The planets and the Moon were placed in the ecliptic of the date and the stars in J2000, 0.37
degrees apart in 2026. Stars, constellations and the Milky Way now shift with the date as well, so
the whole scene is in one frame.

- Date: 2026-09-30
- Kind: fix
- PR: [#136](https://github.com/celestiary/web/pull/136)
- Issue: [#133](https://github.com/celestiary/web/issues/133)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

### The Moon on a real lunar theory

The Moon's position now comes from Meeus's truncated ELP-2000/82 lunar theory, within a few
arcseconds of JPL Horizons over 1950 to 2050, in place of a fixed ellipse that was far off. Its
rotation and orbit periods read 27.32 days, not about a year.

- Date: 2026-09-30
- PR: [#130](https://github.com/celestiary/web/pull/130), [#135](https://github.com/celestiary/web/pull/135)
- Issue: [#87](https://github.com/celestiary/web/issues/87), [#132](https://github.com/celestiary/web/issues/132)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

### Landing on Cesium's terrain, not in it

On Earth, the Moon and Mars the ground under the camera is now the floor. Zoom no longer carries you
into mountains that rise kilometres above the sphere (Everest, Olympus Mons), and landing with
another body targeted no longer clips Cesium's sky into a black edge.

- Date: 2026-09-29
- Kind: fix
- PR: [#90](https://github.com/celestiary/web/pull/90)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Earth in the month's Blue Marble

Earth is NASA's Blue Marble for the month of the simulation date, drawn the same by celestiary and
by Cesium, with high-resolution detail coming in close to the ground. Arriving at Earth and Mars is
smoother. The link is Earth from 20,000 km.

- Date: 2026-09-29
- Featured: yes
- PR: [#89](https://github.com/celestiary/web/pull/89)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@15,20.7446,20Mm;t=9233.1234jd;cq=-0.0108,0.9967,-0.0736,0.031;fov=45deg;s=alpoU)

### Cesium's Moon and Mars swap in smoothly, lit like celestiary's

A body's Cesium layer starts loading when you target it or one of its moons, and crossfades in once
its tiles are ready. The exposure follows the target, so Mars and Earth no longer arrive blown out.
The Moon uses LRO's WAC mosaic, and far planets show again as points. The link is the Moon at
quarter phase from 5,000 km.

- Date: 2026-09-29
- PR: [#83](https://github.com/celestiary/web/pull/83), [#84](https://github.com/celestiary/web/pull/84), [#85](https://github.com/celestiary/web/pull/85)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth/moon@10,68.6276,5Mm;t=9233.1234jd;cq=0.02,0.9773,0.0723,-0.1983;fov=45deg;s=alpoU)

### Mars's sky is no longer washed out

The dust scattering formula had a factor wrong, which made Mars's sky near white from the surface.
It is fixed. Stars show through Cesium's sky, far views lose their speckles, Venus has its colour
back, labels draw over haze, airless moons lose their rim, and `v` hides Cesium's credits.

- Date: 2026-09-28
- Kind: fix
- PR: [#82](https://github.com/celestiary/web/pull/82)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### Cesium is the default, with celestiary's sky over Mars

Cesium's globes are the default for Earth, the Moon and Mars, drawn for every one in range. Cesium
has no atmosphere for Mars, so celestiary's own is drawn over it, and a moon in front of its planet,
Phobos over Mars, keeps its depth so the haze stops at it. The link is Mars from 12,000 km.

- Date: 2026-09-28
- PR: [#79](https://github.com/celestiary/web/pull/79), [#80](https://github.com/celestiary/web/pull/80), [#81](https://github.com/celestiary/web/pull/81)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/mars@15,-7.099,12Mm;t=9233.11246jd;cq=-0.1482,0.8932,-0.0701,0.4187;fov=45deg;s=alpoU)

### A Cesium data view of Earth, the Moon and Mars

Near Earth, the Moon or Mars a Layers button appears. It switches between celestiary's own globe and
Cesium's, with real terrain and imagery; the Moon and Mars need a Cesium ion token. If Cesium's
terrain cannot load, Earth falls back to Natural Earth imagery rather than empty space. The link is
the Ganges plain from 7.5 km.

- Date: 2026-09-26
- PR: [#77](https://github.com/celestiary/web/pull/77), [#78](https://github.com/celestiary/web/pull/78)
- Epic: [#110](https://github.com/celestiary/web/issues/110) Earth appearance parity across the Cesium swap
- Permalink: [Open this view](https://celestiary.org/#sun/earth@25.3376,84.3167,7.502km;t=10054.5173jd;cq=-0.3466,0.1022,-0.5386,0.7612;fov=45deg;s=alpoU)

Behind the scenes: dependency security updates ([#94](https://github.com/celestiary/web/pull/94),
[#124](https://github.com/celestiary/web/pull/124),
[#125](https://github.com/celestiary/web/pull/125),
[#126](https://github.com/celestiary/web/pull/126),
[#127](https://github.com/celestiary/web/pull/127),
[#128](https://github.com/celestiary/web/pull/128)), the data policy, with Git LFS for new large
data and previews that load it from production ([#129](https://github.com/celestiary/web/pull/129)),
the agents' routing table ([#91](https://github.com/celestiary/web/pull/91)), the roadmap
([#123](https://github.com/celestiary/web/pull/123)), and `yarn parity`, a scripted check that
Cesium's and celestiary's Earth, Moon and Mars match
([#134](https://github.com/celestiary/web/pull/134)).

## May 2026

### Place names wait until you zoom in

On a 4K screen every named city showed at the first fly-in. Only the biggest names show from afar
now, and finer ones come in as you close in.

- Date: 2026-05-19
- Kind: fix
- PR: [#76](https://github.com/celestiary/web/pull/76)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Double-click anywhere to land

Double-click or double-tap any point on a body's surface to drop a latitude and longitude marker and
land there, not only at named places. Stars are left out, so you do not land on one by accident.

- Date: 2026-05-19
- PR: [#73](https://github.com/celestiary/web/pull/73)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### A sky view for your phone

Hold your phone up at night and the planets, stars and constellations line up with the real sky,
from the phone's orientation sensors (iOS Safari and Chrome on Android). On a desktop it shows what
the view would be. Land on Mars and look up, and you see Mars's sky.

- Date: 2026-05-07
- Featured: yes
- PR: [#70](https://github.com/celestiary/web/pull/70)
- Permalink: none

### Earth, the galaxy and the grids in their true orientation

Three linked bugs are fixed: the Milky Way's disc now lies in the same plane as the Hipparcos stars,
Earth's rotation is right, and the equatorial, ecliptic and galactic grids are in their real frames.
Sirius lands where its catalogue position says.

- Date: 2026-05-06
- Kind: fix
- PR: [#68](https://github.com/celestiary/web/pull/68)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

Behind the scenes: PR previews under any base path
([#72](https://github.com/celestiary/web/pull/72)) and the automatic production deploy
([#74](https://github.com/celestiary/web/pull/74),
[#75](https://github.com/celestiary/web/pull/75)).

## April 2026

### Stars from the ground at night

Stars show from a planet's surface at night and through deep twilight, while the day sky stays an
opaque blue. From space the lit hemisphere shows its terrain through the haze.

- Date: 2026-04-26
- PR: [#66](https://github.com/celestiary/web/pull/66)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: none

### Places, click-to-land and city lights

Named places (cities, craters, landing sites) appear on Earth, the Moon, Mars, Mercury and Venus as
you come closer. Click one, or search for it, to fly in and land on the surface. Earth's night side
has city lights from NASA's Black Marble, and the latitude and longitude in a link now match the
surface you see. The link goes to New York.

- Date: 2026-04-26
- PR: [#65](https://github.com/celestiary/web/pull/65)
- Epic: [#113](https://github.com/celestiary/web/issues/113) Surface data for every body
- Permalink: [Open this view](https://celestiary.org/#sun/earth/new-york)

### Drag orbits a planet from far, looks around from close

Dragging now orbits a body when you are looking at it from afar, and looks around when you are close
to the surface. A drag-mode setting (auto, pan or orbit) overrides it, which also fixes phones,
which have no Alt key.

- Date: 2026-04-26
- PR: [#64](https://github.com/celestiary/web/pull/64)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Fixed: dragging on a phone

Dragging to rotate did nothing on mobile. Touch, pen and mouse now all work, and a drag keeps
tracking past the edge of the canvas.

- Date: 2026-04-26
- Kind: fix
- PR: [#63](https://github.com/celestiary/web/pull/63)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Reference grids, a first Milky Way, and settings in the link

Equatorial, ecliptic and galactic grids, each switchable, with labels that slide along the screen
edge. A barred-spiral Milky Way, with the Sun on one arm. Constellations, labels, orbits, grids and
the controls travel in the link as `s=`, and Shift+V hides all annotations.

- Date: 2026-04-26
- PR: [#62](https://github.com/celestiary/web/pull/62)
- Permalink: none

### Search from the breadcrumb

The search bar sits in the breadcrumb and searches the part of the sky you are in: named stars and
any Hipparcos number. Highlighting a result previews it in the info panel.

- Date: 2026-04-24
- PR: [#61](https://github.com/celestiary/web/pull/61)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

### Click a star to travel to it

Click a star in the field and fly there. The camera keeps its place through the jump, which ends the
glitch of arriving to look at empty space, and stars stay steady at any distance.

- Date: 2026-04-24
- PR: [#60](https://github.com/celestiary/web/pull/60)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

Behind the scenes: a plan for the portal library ([#67](https://github.com/celestiary/web/pull/67)).

## March 2026

### Saturn's rings, lit and shadowed

Saturn's rings have a shader of their own: ice glints, rings that brighten when backlit, and
Saturn's shadow falling across them, with the rings' shadow on Saturn.

- Date: 2026-03-25
- Featured: yes
- PR: [#58](https://github.com/celestiary/web/pull/58)
- Epic: [#111](https://github.com/celestiary/web/issues/111) Distinctive appearances: Sun, gas giants, rings, auroras
- Permalink: [Open this view](https://celestiary.org/#sun/saturn@21.6445,-12.6257,215.888389Mm;t=9580.0073jd;cq=-0.0914,0.5421,0.0816,0.8314;fov=45deg)

### Shareable links to any view

The address now holds the whole view: the target, the date, the camera's place and direction, and
the field of view. It updates a second after the camera settles, and pasting it in a new tab
restores the view nearly pixel for pixel. The link is Mars.

- Date: 2026-03-25
- Featured: yes
- PR: [#57](https://github.com/celestiary/web/pull/57)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: [Open this view](https://celestiary.org/#sun/mars@-22.0096,-139.5125,6.210169Mm;t=9579.9256jd;cq=0.2236,-0.5002,0.085,0.8322;fov=45deg)

### Atmospheres from precomputed scattering

Skies and planetary limbs now use Bruneton's precomputed scattering instead of a ray-march per
pixel, so there are no stepping artifacts. The link is Earth from 20,000 km.

- Date: 2026-03-24
- PR: [#55](https://github.com/celestiary/web/pull/55)
- Epic: [#109](https://github.com/celestiary/web/issues/109) Physically based light and exposure
- Permalink: [Open this view](https://celestiary.org/#sun/earth@15,20.7446,20Mm;t=9233.1234jd;cq=-0.0108,0.9967,-0.0736,0.031;fov=45deg;s=alpoU)

### Fly the camera like a spaceship

The arrow keys pitch and roll the camera, dragging looks around, and Option+drag orbits a planet.
Zoom approaches a surface smoothly and never clips through it, and going to a body flies there in
about a second and a half with no jump.

- Date: 2026-03-22
- PR: [#54](https://github.com/celestiary/web/pull/54)
- Epic: [#118](https://github.com/celestiary/web/issues/118) Navigation, time and sharing
- Permalink: none

Behind the scenes: files moved into `js/scene/`, ESLint 9 and the `yarn precommit` check
([#56](https://github.com/celestiary/web/pull/56)).

## February 2025

Behind the scenes: esbuild updated to 0.25 ([#51](https://github.com/celestiary/web/pull/51)).

## January 2025

### Star names and constellations on by default

Star labels and constellation lines are on when you open celestiary, the starting camera is set
farther back, and the planet-name toggle works.

- Date: 2025-01-22
- PR: [#48](https://github.com/celestiary/web/pull/48), [#49](https://github.com/celestiary/web/pull/49)
- Permalink: none

Behind the scenes: three.js upgrades, which got the stars looking good again
([#46](https://github.com/celestiary/web/pull/46),
[#47](https://github.com/celestiary/web/pull/47)), and a security update to cross-spawn
([#45](https://github.com/celestiary/web/pull/45)).

## February 2024

### The planets on VSOP87

The major planets are placed with the VSOP87 theory. The simulation clock shows the date more
clearly, and pausing it works properly.

- Date: 2024-02-18
- PR: [#38](https://github.com/celestiary/web/pull/38)
- Epic: [#112](https://github.com/celestiary/web/issues/112) Accurate ephemerides and orientation
- Permalink: none

## July 2023

Behind the scenes: security updates to semver and word-wrap
([#36](https://github.com/celestiary/web/pull/36),
[#37](https://github.com/celestiary/web/pull/37)).

## February 2023

Behind the scenes: lint fixes ([#33](https://github.com/celestiary/web/pull/33)) and a security
update to json5 ([#34](https://github.com/celestiary/web/pull/34)).

## January 2022

Behind the scenes: three.js updated to 0.137 ([#29](https://github.com/celestiary/web/pull/29)).

## December 2021

Behind the scenes: a fix-up ([#28](https://github.com/celestiary/web/pull/28)).

## January 2021

Behind the scenes: a Safari fix: no `class static`, ES modules marked in `package.json`, and GLSL
version checks for texture lookups ([#18](https://github.com/celestiary/web/pull/18)).
