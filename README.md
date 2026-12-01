# Celestiary

A celestial simulator in the browser, inspired by
[Celestia](https://celestiaproject.space/) and written in
JS, three.js and GLSL: the Sun's system, the stars and the galaxies at
their real scale, positions and brightness, at any date.

**Try it at https://celestiary.org/**

<table>
  <tr>
    <td width="50%"><a href="https://celestiary.org/"><img src="public/images/home/tonight.webp" alt="Tonight's sky"/></a><br/><b>Tonight's sky</b>: the stars over you tonight, from where you are.</td>
    <td width="50%"><a href="https://celestiary.org/#sun/earth@-38.1501,-99.3434,12.104919Mm;t=now;cq=0.3284,-0.0652,-0.0081,0.9423;fov=45deg;s=alpoGF"><img src="public/images/home/earth.webp" alt="Earth"/></a><br/><b>Earth</b>: the day side as it is this minute, under the latest day's clouds.</td>
  </tr>
  <tr>
    <td width="50%"><a href="https://celestiary.org/#sun@-50.7478,-141.4986,23.604464Gm;t=8873.409722jd;cq=0.376,-0.4341,0.206,0.7923;fov=5.5deg;s=alpoGxF;time:rate=64;layers:sun=euv"><img src="public/images/home/eruption.webp" alt="The Sun erupts"/></a><br/><b>The Sun erupts</b>: a coronal mass ejection lifts off, as a space observatory's cameras show it.</td>
    <td width="50%"><a href="https://celestiary.org/#sun@27.7228,47.4569,30373373.135557Tm;t=9779.5692jd;cq=-0.436,0.7975,0.0666,0.4116;fov=45deg;ev=1.33;s=alovTF"><img src="public/images/home/gaia.webp" alt="Gaia's stars"/></a><br/><b>Gaia's stars</b>: a million stars and the Milky Way, from 3,200 light-years out.</td>
  </tr>
</table>

## By the numbers

- **About a million stars**: 106,747 in the bundled catalogue (from
  Hipparcos), with 925,686 more from Gaia DR3 down to magnitude 10.8,
  streamed in tiles and moving with the date. About 3,400 star names, 88
  constellations.
- **The planets on VSOP87**, the Moon on ELP-2000/82 (within 4 km of JPL
  Horizons, 1950 to 2050), and every body turned by the IAU's rotation
  models: 8 planets, Pluto and Rubin's dwarf planet candidate 2026 ED138,
  19 moons, and the Webb telescope at its Horizons positions.
- **8,405 named places** on 24 bodies, mostly from the IAU's gazetteer: craters,
  mountains, landers and rovers, cities and observatories.
- **About 11,600 satellites** round Earth from CelesTrak, on SGP4: the
  stations, GPS, the geostationary ring, all of Starlink and Iridium, and
  the Deep Space Network's live links.
- **175 galaxies** from SPARC, and the Milky Way from published
  structural models.
- **Physical light**: stars, the Sun and the sky in physical units, an
  exposure metered like the eye's, and one tone map.
- **Any date**, shareable: every view is a link, with its time, camera
  and settings.

## Highlights

- **The Sun by date**: sunspots from the observed record, flares,
  prominences, the corona and the solar wind; eclipses as the Moon
  passes; and an EUV and coronagraph view where coronal mass ejections
  erupt.
- **Earth as it is today**: the day's clouds from NASA's satellites, ray
  marched into volumes you can fly through from 30 km down; the day's sea
  ice, back to 1978; the months' Blue Marble blended day by day; a blue
  limb and orange sunsets from the measured air; and Cesium's terrain and
  imagery up close, with New York in 3D.
- **Earth breathing**: the clock steps from noon to noon and a year of
  snow, green and ice goes by in seconds.
- **Gaia's million stars** and **the Milky Way** drawn from its bar,
  arms, dust and warp, and **175 galaxies** to fly to, each with its
  rotation curve.
- **The Moon** lit and shaped like the real one, its frozen orbits, and
  a spacecraft you can fly there on an integrated transfer.
- **Satellites and networks**: the ISS, GPS and the geostationary ring
  where they are on the date; Starlink's whole constellation; Iridium's
  crosslinks; the Deep Space Network's antennas talking to spacecraft
  live.
- **Rubin Observatory**: the telescope on Cerro Pachón following 2026
  ED138, its survey cadence, and its discovery image on the sky where it
  was taken.
- **Suntan**: a concept mission to the Sun's surface on Parker Solar
  Probe's path, with its sensors' readings.
- **Mars's day sky**, **Saturn's rings** lit and shadowed, a sky view for
  your phone, and **human expansion** across the stars.

See [What's new](CHANGELOG.md) for everything that's landed, the
[ROADMAP.md](ROADMAP.md) for what's planned and in what order, and the
[epics](https://github.com/celestiary/web/issues?q=is%3Aopen+label%3Aepic)
for the work in each area.

## Design

See [DESIGN.md](DESIGN.md)

## Development
```
yarn install
yarn test
yarn serve
# Visit http://localhost:8080/
```

`yarn serve` builds and then watches: edits in the source directory are in
the app on a page refresh.  `yarn precommit` runs lint, all the tests and
the bundle check.  Working norms for contributors, human and agent, are in
[AGENTS.md](AGENTS.md).

## Deploy
The app is served at https://celestiary.org/ (the user page,
`celestiary/celestiary.github.io`, with celestiary.org as its custom domain).
The old `celestiary.github.io` addresses redirect there.  It deploys
automatically on push to `main` from this repo:

- `.github/workflows/deploy-prod.yml` builds with `BASE_PATH=/` and pushes
  to `celestiary/celestiary.github.io`'s `gh-pages` branch via an SSH deploy
  key (secret `CELESTIARY_GITHUB_IO_DEPLOY_KEY`), serving the user page.
  Its build writes `CNAME` (the custom domain, which the deploy would
  otherwise wipe), `robots.txt` and `sitemap.xml` (`esbuild/site.js`).

This repo's own Pages site, at `celestiary.org/web/`, hosts the PR previews,
at `celestiary.org/web/pr-preview/pr-NNN/` via
`.github/workflows/pr-preview.yml`.  The rest of `/web/` is a stub
(`.github/workflows/gh-pages.yml`) that sends old `/web/` links to the root,
query and `#` fragment kept.  See DESIGN.md, "Hosting and the domain".

## Performance
The first load is kept lean, with budgets checked in CI (`yarn
bundle-check`, `yarn load-budget`): the page, its scripts, the bodies and
the naked-eye stars come first, and the rest of the stars, the ephemeris,
textures, Gaia's tiles, places and galaxies load after the first frame or
when they're needed.  See DESIGN.md, "Load budgets" and "What loads when".
