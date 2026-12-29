<img src="./public/icons/icon.svg" width="64" height="64" alt="SkySpan">

**English** | [简体中文](./README.zh-CN.md)

# SkySpan

[MIT](./LICENSE) · [Data and credits](./THIRD-PARTY.md) · [Upstream demo](https://ntars.github.io/skyspan/) · [Measurements and methods](./docs/verification.md)

**SkySpan tests AI coding capability against real astronomical and geographic data.** Zoom continuously from a solar-system overview spanning about 130 AU to a patch of Earth roughly a hundred metres across. Earth stays spherical throughout. Code draws the sky, planets, clouds and terrain at runtime. The app works offline and has a Simplified Chinese interface.

This branch opens on Earth. Press `R` for the overview and scroll in to try the full route. The Pages link above points to the upstream project. Use a local build for the changes in this branch.

[Install](#install) · [Quick start](#quick-start) · [Core characteristics](#core-characteristics) · [Limits](#known-issues--limitations) · [Roadmap](#roadmap) · [Related files](#related-files) · [Contributing](#contributing)

## Overview

Can a single camera travel from planetary orbits to the ground while preserving spatial relationships, given orbital data, vector outlines and elevations, with no supplied planet textures, satellite images or 3D models?

The checks cover the camera’s measured position, coverage on the sphere, discrepancies against an independent ephemeris reader and offline behaviour. The project is intended for studying and reproducing the implementation. Search navigates built-in scenes. SkySpan does not support astronomical lookup, observing plans, star-chart queries or science Q&A. It is unsuitable as an astronomy teaching or research reference, or for surveying.

### Strengths and Limits

| Goal | Observed result | How to check |
| --- | --- | --- |
| No external visual assets | One app icon and six binary elevation files. Code generates the scene. | `npm run verify:build` checks common media extensions and output files |
| Continuous zoom | In a 1440 × 900 nadir view, the short side spans about 131 AU at overview and 76 m at the surface limit. | `npm run test:e2e -- --reuse-build 08-scale` drives the browser wheel and checks the camera frame by frame |
| Reproducible positions | Across 190 positions at 19 epochs, the largest angular difference between the default model and DE440s was 19.078 arcseconds. | `npm run verify:orbits` and the [per-body results](./docs/verification.md) |
| Offline operation | The portable file starts offline. The site can reload a shared view after precaching. | [Offline checks](./docs/release.md) |
| Traceable elevations | Earth probes use a 0.1° grid. Five other bodies have measured relief with ten finer regions. | `node --test tests/unit/surface.test.mjs tests/unit/relief.test.mjs` |

## Key Features

- **Read the scale.** The header shows the current scale, target and short-side span. Drag the scale to zoom. During repeated arrow-key input, the dot marks the destination and a thin line tracks the camera. The overview retains Earth as the zoom target. The bright central marker identifies the Sun where the two markers overlap.
- **Select a body.** The strip and directory (目录) cover the Sun, eight planets, 23 moons, five dwarf planets, three asteroids and three comets. Select the target name in the header for an orbit diagram, related moons and current values.
- **Move through time.** Drag the timeline or enter a date from midnight UTC on 1 January 2000 through midnight on 1 January 2100. Step by a day or play in either direction. Six rates range from real time to one year per second. A month and a year represent 30 and 365 days in these controls.
- **Inspect the ground.** Pan, tilt and toggle terrain, lighting and geography. Tap Earth to pin a probe. Tap its readout to copy coordinates and an estimated elevation or depth. The coordinate display expands to five decimal places as you zoom in.
- **Revisit a scene.** Use saved views, links, portable view codes or 目录 → 选景. Press `P` for a PNG without interface elements.

## Core Characteristics

### Code-only rendering

The sky combines 9,096 stars from BSC5 with procedurally generated faint stars and the Milky Way. Shaders and procedural noise generate planet surfaces, ring divisions, cloud bands and the solar corona. Earth draws on Natural Earth 1:10 million vectors, resampled Mapzen/AWS Terrain Tiles and GeoNames population data. The only separate icon is `public/icons/icon.svg`. Elevation files are in `public/data/`. The app needs no map service, web fonts or asset CDN.

### Exploring other worlds

The directory (目录 → 选景) offers 39 views in eight groups. Search for “Great Red Spot close-up”, “Saturn polar hexagon”, “Enceladus tiger stripes” or “67P neck” to restore the lighting and camera for each scene. Each comet now has a zoom limit based on its nucleus shape. Default framing and older auto-fit links still work.

NASA PDS altimetry and stereo data shape Mars, the Moon, Mercury, Ceres and Vesta. Global grids drive the large-scale silhouettes and slopes. Ten regional grids gradually refine shading as the camera approaches features such as Valles Marineris and Copernicus. Together the five bodies use 28,445,312 height samples. See [data sources](./THIRD-PARTY.md) for spacing, resampling and coverage limits.

### Cross-scale camera

Wheel, pinch, keyboard and scale controls share a logarithmic coordinate in metres. For Earth the scale measures height above the surface mesh. Other bodies use centre distance. In a nadir view the short-side span is `2 × height × tan(24°) × min(1, viewport width / viewport height)`. At 1440 × 900 the overview-to-ground ratio is about 2.57 × 10¹¹, or 11.4 orders of magnitude using the same metric at both ends.

### Real orbits and real-time alignment

The eight planets, Pluto and the Moon use astronomy-engine by default. Developers can supply a local DE440s kernel. Earth orientation combines precession, nutation, apparent sidereal time and IERS UT1−UTC data. The terminator, apparent solar time and Earth orientation use the same instant. Other small bodies and moons follow approximate orbits.

## Design Details and Engineering Trade-offs

### Earth accuracy

The elevation grid holds 3600 × 1800 samples quantized in 5 m steps. Probes use interpolated heights or static lake levels. In ice-covered regions, the grid can report a negative value. It does not measure the height of the ice surface. If neither a reference level nor a grid cell falls within a lake, only coordinates are available. The displayed 0.08 m/px describes screen sampling for one viewport. It conveys no such accuracy for elevation, buildings or roads.

### Spherical surface

Camera rays determine the footprint on Earth. An offscreen canvas supplies the corresponding texture to a local spherical mesh. Quick movements use a coarse image for coverage, then a worker refines it. Tilt to see the curved horizon. Shading depicts mountain relief on the sphere without displacing mesh vertices to mountain heights.

From orbit, land and water boundaries constrain reflections and city lights. Cloud shadows follow the Sun. At close range, the renderer interpolates broad relief from a fixed geographic grid and samples smaller ridges per pixel. Shore shading follows the lake and island outlines. Ripples and wind-blown snow are simulated and have no effect on probe readings.

### Asteroid belt

The main belt and Kuiper belt use seeded point sets with distance-dependent motion. They represent a distribution. Individual points have no catalogue identity.

## Tech Stack and Dependencies

ES modules, Three.js, WebGL 2, GLSL, Canvas 2D, Web Workers and a service worker. Runtime dependencies are `three` and `astronomy-engine`. Vite builds the site. See [package-lock.json](./package-lock.json) for exact versions.

## Install

If you have the portable edition, open `SkySpan.html` in a WebGL 2 browser. For development, use Node.js 22 or later in the extracted repository root.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/). Development mode skips offline caching. Installing dependencies requires a network connection or a populated npm cache.

## Quick Start

1. The clock starts paused at the current time. Press `R` for the overview. Keep Earth (地球) as the target, then scroll in or drag the scale towards the ground. On a portrait phone, drag to the right on the scale above the body strip.
2. Near the surface, Shift-drag or slide two fingers together to tilt. Select 北 or press `F` to face north and look straight down. Scroll out to follow the route back into orbit.
3. For a repeatable run paste `SkySpan?view=solar&t=2026-12-24T03:00Z` into search. Try `Himalayan ridges`, `Yangtze estuary` or `Ring shadow` to open a preselected view and time.

| Action | Desktop and touch |
| --- | --- |
| Rotate or pan, zoom | Drag, wheel, `+` / `−`. Drag with one finger or pinch on touchscreens |
| Navigate and tilt | Arrows or WASD. Near Earth use Q / E, right-drag or Shift-drag |
| Select a target, show details, go to the surface | Select a body in the strip. Swipe on phones. Select the target name for details. Press `C` for the surface |
| Focus with the keyboard | `0` for the Sun, `1` through `8` for the planets, `9` for Earth. In space, Enter selects a body near the centre of the view |
| Play or pause, jump to date, return to now | Space, `J`, `T` |
| Search, layers, saved views, share | `/`, `L`, `B`, `U` |
| Hide interface, export, help, close or go back | `H`, `P`, `?`, Esc |

## Deployment (GitHub Pages)

Run `npm run build` to generate `dist/` and `npm run preview` to inspect it locally. Serve the entire directory at a root or subpath. On HTTPS or localhost, wait for 帮助 → 离线使用 to confirm that caching finished before disconnecting. Run `npm run build:portable` separately to create `portable/SkySpan.html`. See [builds and deployment](./docs/release.md) for the Pages workflow and offline updates.

## Configuration

No keys are required. URLs and bookmarks share the same parameters. Use `t` or legacy `jd` for time, `focus/dist/yaw/pitch` for the orbit camera, and `view=surface&lon=…&lat=…&zoom=…` for the ground. Optional parameters include `tilt/heading` and `on/off` layers. Use `?view=solar&focus=sun` for a Sun-centred overview. See [architecture and view codes](./docs/architecture.md) for the parameter table and examples.

## API

### Ephemeris interface

This example imports source modules from the project root. Positions are in metres. J2000 equatorial coordinates map to scene axes `(X, Z, −Y)`.

```js
import { ephemeris, moonGeocentric } from './src/core/ephemeris.js'
import { BODY_BY_ID } from './src/data/bodies.js'
import { julianDate } from './src/core/astro.js'

const jd = julianDate(new Date('2026-12-24T03:00:00Z'))
const earth = ephemeris.positionOf(BODY_BY_ID.earth, jd)
const moon = moonGeocentric(jd).vec
console.log(earth, moon)
```

`await ephemeris.loadDE440(arrayBuffer)` takes a local J2000 SPK Type 2 kernel. SkySpan neither bundles nor downloads the BSP. [Verification](./docs/verification.md) covers differences, target definitions and time approximations.

## Directory Structure

| Directory | Contents |
| --- | --- |
| `src/core/` | Camera, ephemeris, Earth orientation, terrain and view state |
| `src/data/`, `public/data/` | Numerical constants, geography, presets and binary elevation grids |
| `src/render/`, `src/shaders/` | 3D scene, surface window, workers and shaders |
| `src/ui/` | Scale, navigation, timeline, search, labels, bookmarks and offline status |
| `tests/`, `scripts/` | Unit tests, browser scenarios, reference samples, build and verification scripts |

## Performance

The site totals 29.30 MiB, or 24.93 MiB with each file gzipped separately. The portable HTML is 36.78 MiB. The five new elevation files total 15.86 MiB. The offline site precaches all six grids. The renderer decodes each additional file on first approach. Actual traffic depends on server compression and caching. Startup generates textures locally and can take longer on low-power GPUs or software rendering. The [measurements](./docs/verification.md) include seven terrain views and the extra cost of shading lake water.

## Security and Privacy

The app uses system fonts and stores bookmarks in the browser. A shared view includes time, geographic location, camera and layers. Opening a web link sends query parameters to its server. Pasting it in search parses the parameters locally without visiting the source URL. Portable view codes omit the local path.

## Compatibility

Use a modern WebGL 2 browser with `DecompressionStream('gzip')` for the additional terrain. Calculations fall back to the main thread when workers are unavailable. Installation, clipboard access and local storage depend on platform policy. Moving or renaming the portable file can change where the browser keeps its bookmarks.

## Known Issues & Limitations

- Clouds, solar activity, colours and small surface features are simulated. Uranus’s narrow rings and Saturn’s F ring are widened for visibility. Elevation probes are available on Earth only. Search and labels cover built-in entries. The project is limited to the solar system.
- Distant markers are enlarged for visibility. Orbit lines show shapes. Small bodies and most moons use approximate orbits. Moon phase uses geocentric geometry and excludes lunar eclipses.
- The UT1−UTC table ends on 23 November 2026 and uses endpoint values outside its range. Some DE440s targets are system barycentres. Sample differences cannot bound the error at other times.
- The surface centre is limited to ±85° latitude. Estimated heights may differ substantially around ice sheets, lakes and steep slopes. Rapid movement shows a low-resolution preview first.

## Versioning

Releases follow the main branch. Git commits identify source revisions. File content determines the site cache version. The package version serves the toolchain.

## Roadmap

Extend continuous zoom checks to more devices, add more epochs and bodies to independent comparisons, and measure startup and large surface movements on low-power hardware.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). `npm test` runs the calculation tests. Browser scenarios, build verification and ephemeris comparisons have separate commands.

## License

The project code is licensed under [MIT](./LICENSE), copyright Ntarstudio. Third-party code and data retain their own terms.

## THIRD-PARTY.md Compliance

See [THIRD-PARTY.md](./THIRD-PARTY.md). The site includes `NOTICE.txt`. The portable file embeds the same credits in `#notices`.

## Related Files

[Architecture and parameters](./docs/architecture.md) · [Verification](./docs/verification.md) · [Builds and deployment](./docs/release.md) · [Naming and topics](./docs/naming.md) · [Security](./SECURITY.md) · [Code of conduct](./CODE_OF_CONDUCT.md)
