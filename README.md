# SkySpan

English · [简体中文](./README.zh-CN.md)

SkySpan is a browser-based 3D solar system explorer. It opens on the sunlit side of Earth with the clock paused at the current time. Drag to find the night side, zoom out to see the planetary orbits, or search for a location on Earth.

The atlas includes the Sun, eight planets, 23 moons, five dwarf planets, three asteroids and three comets. The interface is in Simplified Chinese. Search also recognizes English names for bodies and places.

## A few things to try

Open 全部 → 选景 for 14 views framed around a feature and the light falling on it. Search also finds `Great Red Spot`, `First quarter` and `Herschel`. A preset pauses the clock at its displayed UTC time. Select 现在 to return to the present.

- **Watch the Moon wax.** Choose 月球 (Moon), open 天体资料 (Details), and select 跟随地球 (Follow Earth). Set the UTC clock to `2024-04-15 19:13` and play at one day per second. The Moon moves from first quarter toward full. Drag to leave tracking and see the far side.
- **Look along Saturn’s rings.** Select 土星 (Saturn) and drag vertically. Look for the dark division in the rings and their shadow on the planet. 查看卫星 opens its moons.
- **Explore the Himalayas.** Search for `Himalayas`. Shift-drag or slide two fingers to tilt the view. Tap to pin an elevation estimate, then tap the reading to copy it.
- **Find Beijing at night.** Search for `Beijing`, jump to `2026-12-24 16:00` UTC, and toggle 昼夜 (Day and night) to compare the relief and the simulated lights.

On a desktop, select a body on the right or click the orbit diagram on the left to see the nearby orbits. On a phone, swipe the strip at the bottom and tap the body name at the top for details.

Hover over the timeline to preview a date. Drag to change the date or select the displayed time to set the hour and minute in UTC.

| Action | Shortcut |
| --- | --- |
| Search by name or paste a shared view | `/` |
| Solar system overview, focus, Earth surface | `R`, `F`, `C` |
| Play or pause, jump to UTC date, return to now | Space, `J`, `T` |
| Layers, saved views, share | `L`, `B`, `U` |
| Hide the interface, export a clean PNG | `H`, `P` |
| Help and offline status, close or go back | `?`, Esc |

Saved views stay in the current browser. Sharing copies a URL on the web and a `SkySpan?` code in the portable edition. Paste either format into the search field. Automatic framing adapts to the receiving screen. Manual zoom keeps the chosen distance.

## Run locally

Use a WebGL 2 browser and Node.js 22 or later for development.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/). The development server skips offline caching.

| Command | Result |
| --- | --- |
| `npm test` | Run the calculation tests |
| `npm run build` | Build the static site in `dist/`, including the offline manifest and `NOTICE.txt` |
| `npm run preview` | Preview an existing build over HTTP |
| `npm run test:e2e -- --reuse-build` | Test the current build in Chrome, Edge or Chromium |
| `npm run build:portable` | Produce a single self-contained file at `portable/SkySpan.html` |

Deploy the entire contents of `dist/` at a root or subdirectory. On HTTPS or localhost, check the offline status in Help after the first load. The portable HTML works from the first launch without a server or a network connection. Renaming or moving it can change how a browser associates saved views with the file.

## What the simulation shows

The timeline runs from 1 January 2000 to 1 January 2100. The planets, Pluto and the Moon use astronomy-engine by default. Other small bodies and moons use approximate orbits. Orbit paths and distant markers are visual guides.

The Moon’s illuminated fraction uses geocentric geometry, excluding eclipses. Tracking looks along the Earth–Moon direction at close range. Weather, night lights, solar activity and surface textures are procedural illustrations.

Earth’s elevation grid has 0.1° spacing, about 11 km at the equator. Measurements use interpolated grid data or lake-level estimates even when the display adds finer relief. In ice-covered regions, grid elevations can differ substantially from the height of the ice surface. The map is unsuitable for surveying or navigation.

[Architecture and view parameters](./docs/architecture.md) · [Deployment](./docs/release.md) · [Contributing](./CONTRIBUTING.md) · [Data and credits](./THIRD-PARTY.md) · [MIT license](./LICENSE)
