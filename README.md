# OmniTrack Live

A real-time global telemetry dashboard that tracks live **aircraft (ADS-B)**, **ships and boats (AIS)** and **road vehicles** on one dark-mode map. It has glassmorphic HUD controls and an animated radar/particle background.

It works without any API keys. Optional keys (AISStream, TomTom) add more live coverage.

## Quick start

```bash
npm start            # node server.js, no dependencies to install
# → http://localhost:5173
```

You need Node 18 or later. The bundled `server.js` serves the static app. It also provides a small allow-listed same-origin proxy at `/proxy?url=…`, which the app uses only when a browser blocks a direct API call (CORS, ad blockers, corporate proxies).

Any static server works too (`npx serve .`, `python3 -m http.server`). Without `server.js` the proxy fallback is unavailable, and the app goes straight to its simulation fallbacks.

## Data sources

| Layer | Primary (keyless) | Fallbacks / optional |
|---|---|---|
| ✈️ Planes | [airplanes.live](https://airplanes.live/api-guide/) `v2/point/{lat}/{lon}/250` | [OpenSky Network](https://openskynetwork.github.io/opensky-api/) `states/all` (bounded box) → regional flight simulator |
| 🚢 Ships | [Fintraffic Digitraffic AIS](https://www.digitraffic.fi/en/marine-traffic/) (Baltic/Nordic, incremental polling + vessel metadata) | [AISStream.io](https://aisstream.io) WebSocket (global, needs key) · shipping-lane simulator for every other ocean |
| 🚗 Vehicles | Real arterial geometry from [OpenStreetMap Overpass](https://overpass-api.de) with a vehicle-flow model | [TomTom Traffic](https://developer.tomtom.com/) flow + incident tiles (needs key) · offline synthetic grid near major cities |

Base maps: CARTO Dark Matter (default), Esri World Imagery, OpenStreetMap.

### Honest labelling

The app always shows whether data is real or modelled:

- Header badges, sidebar sources and the inspector show **LIVE** or **SIM** for every target.
- Simulated ships move along major shipping lanes and anchorages. The lanes were checked against Natural Earth 1:10m coastlines, so ships don't sail over land.
- Simulated ships appear only where no live AIS feed covers the view.
- Road vehicles are always modelled, because there is no open real-time vehicle-position feed. They drive on real OSM motorway, trunk, primary and secondary roads, with speed "traffic waves". For real congestion data, add a TomTom key.

## Features

- **Header:** animated radar logo, live UTC clock, per-feed status badges and polling rate, and quick-jump presets (English Channel, Singapore Strait, New York/JFK, Helsinki/Baltic, Colombo, Tokyo Bay).
- **Sidebar:**
  - layer toggles with live in-view counters
  - search by callsign, ICAO hex, registration, MMSI, vessel name or vehicle ID (press Enter to fly to the first match; `/` focuses the search box)
  - refresh interval slider (5–30 s), Pause/Resume and Refresh now
  - base-map switcher and the TomTom overlay toggle
- **Inspector drawer:** speed gauge, compass rose, altitude, draught or speed-vs-limit bar, exact coordinates, follow mode, and a glowing trail on the map.
- **Smooth motion:** markers are dead-reckoned from their last fix using speed and course, and blended toward each new fix. Custom SVG markers rotate along the shortest arc to the new heading.
- **Resilience:** request timeouts, back-off on HTTP 429, a CORS proxy retry and de-duplicated toast notifications. Every feed has a fallback, so the map is never empty.

## Project layout

```
index.html              App shell (Leaflet, Lucide, Tailwind via CDN)
css/app.css             Glass HUD, markers, Leaflet theme, keyframes
js/main.js              Bootstrap + polling scheduler
js/config.js            Presets, endpoints, palette, defaults
js/store.js             Persisted settings, runtime state, event bus
js/map/                 Leaflet setup + entity layer (interpolation, trails)
js/feeds/               aviation.js, maritime.js, ground.js
js/sim/                 Flight + vessel simulators, shipping lanes, path math
js/ui/                  Header, sidebar, inspector, settings modal, toasts, icons, canvas background
js/utils/               Geodesy, networking, PRNG, ICAO/MMSI registries
server.js               Static server + allow-listed CORS proxy
```

Keys you enter are stored only in your browser's `localStorage`.
