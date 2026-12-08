# OmniTrack Live — Nexus Radar

**Real-time global telemetry dashboard: live aircraft (ADS-B), ships (AIS) and road traffic on one dark-mode map.**

All data is fetched live from free, open internet APIs. No API keys and no build step are needed.

🔗 **Live demo:** https://omnitrack-live.vercel.app

![Stack](https://img.shields.io/badge/stack-Vanilla_JS_·_Leaflet_·_Tailwind-06b6d4) ![Node](https://img.shields.io/badge/node-%3E%3D18-10b981) ![License](https://img.shields.io/badge/license-MIT-f59e0b)

---

## Features

- **✈️ Live aircraft:** positions from adsb.lol, with adsb.fi and the OpenSky Network as automatic fallbacks. The inspector shows callsign, registration, aircraft type, altitude, vertical rate and squawk.
- **🚢 Live ships:** Fintraffic Digitraffic AIS (Baltic/Nordic, no key), plus optional global AISStream.io. Every other ocean is filled by a shipping-lane simulator, and simulated ships are always labelled.
- **🚗 Live road traffic:**
  - Roadside traffic sensors (Digitraffic Road, Finland) show the real 5-minute average speed and traffic volume. They are colour-coded by congestion and refresh every minute.
  - Vehicles are modelled on the real road network. Road geometry comes from OpenStreetMap through Overpass mirrors, with the OSRM router as a backup and a synthetic grid if both fail.
  - Optional TomTom live congestion and incident tiles.
- **📡 Self-updating "APIs & keys" page:** a live status board for every external API (status, latency, direct or proxy, call count). It updates automatically from the app's real requests, and a **Check now** button re-polls every feed.
- **🔑 Automatic server keys:** set `TOMTOM_KEY` / `AISSTREAM_KEY` as environment variables and every visitor gets those layers with nothing to paste. The app picks up changed keys without a reload.
- **🛡️ Resilience:**
  - Every feed has a fallback chain, so the map is never empty.
  - A same-origin CORS proxy is used for APIs that browsers block.
  - Per-source back-off on HTTP 403/429.
  - Dead Overpass mirrors are remembered and skipped.
  - On Vercel, proxy responses are CDN-cached to protect free rate limits.
- **Smooth HUD:**
  - Markers are dead-reckoned between fixes.
  - Inspector with speed gauge and compass.
  - Search by callsign, hex, MMSI, vessel or sensor.
  - Quick-jump presets and three base maps (keyless Esri Dark Gray, satellite, OSM).

## Data sources

| Layer | Primary (keyless) | Fallbacks / optional |
|---|---|---|
| ✈️ Planes | [adsb.lol](https://api.adsb.lol/docs) | [adsb.fi](https://github.com/adsbfi/opendata) → [OpenSky Network](https://openskynetwork.github.io/opensky-api/) → flight simulator |
| 🚢 Ships | [Digitraffic Marine AIS](https://www.digitraffic.fi/en/marine-traffic/) | [AISStream.io](https://aisstream.io) (key) · shipping-lane simulator |
| 🚗 Traffic, live | [Digitraffic Road TMS sensors](https://www.digitraffic.fi/en/road-traffic/) (Finland) | [TomTom Traffic](https://developer.tomtom.com/) tiles (key) |
| 🛣️ Road network | [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) (4 mirrors) | [OSRM](https://project-osrm.org/) routes → synthetic grid |
| 🗺️ Base maps | Esri Dark Gray Canvas · Esri World Imagery · OpenStreetMap | |

> **About the road layer:** no open data source publishes the GPS position of every car in real time. Live road data comes from fixed sensors (Finland, keyless) and from TomTom congestion tiles (worldwide, free key). The individual cars are a flow model on real roads, and they are labelled **SIM**.

## Quick start (local)

```bash
git clone https://github.com/SACHITH-KAVISHKA/-nexus-radar.git
cd -nexus-radar
npm start
# → http://localhost:5173
```

You need Node 18 or later. There are no runtime dependencies. `server.js` serves the app and the same `/api/*` routes that the Vercel deployment has.

### Optional keys

```bash
cp .env.example .env   # then fill in TOMTOM_KEY / AISSTREAM_KEY
```

Users can also paste their own keys in **APIs & keys**. Those keys are stored only in their browser's `localStorage`.

## Deploy to Vercel

1. Import this repository at [vercel.com/new](https://vercel.com/new). There is no build step: `vercel.json` serves the folder as static files and `api/*.js` as serverless functions.
2. Optional: add the `TOMTOM_KEY` and `AISSTREAM_KEY` environment variables, then redeploy.

Or deploy from the command line:

```bash
npx vercel --prod
```

## API routes

| Route | Purpose |
|---|---|
| `GET /api/health` | Lets the app detect that the proxy is available |
| `GET /api/proxy?url=…` | Allow-listed CORS proxy for the data APIs above. It adds CDN caching on Vercel |
| `GET /api/config` | Optional server-provided keys from environment variables |

## Project layout

```
index.html               App shell (Leaflet + Lucide via CDN, precompiled Tailwind)
css/app.css              Glass HUD, markers, Leaflet theme
css/tailwind-input.css   Tailwind entry; rebuild with `npm install && npm run build:css`
css/tailwind.build.css   Precompiled Tailwind output (checked in)
js/main.js               Bootstrap, server-config loading, polling scheduler
js/config.js             Endpoints, presets, palette, defaults
js/store.js              Persisted settings, runtime state, API registry, event bus
js/feeds/                aviation.js · maritime.js · ground.js (roads + live sensors)
js/map/                  Leaflet setup, entity layer (interpolation, trails)
js/sim/                  Flight/vessel simulators, shipping lanes, path math
js/ui/                   Header, sidebar, inspector, APIs & keys page, toasts, icons
js/utils/                Networking (+ API health), geodesy, PRNG, ICAO/MMSI registries
lib/proxy-core.js        Proxy + config logic shared by server.js and api/*
api/                     Vercel serverless functions (proxy, health, config)
server.js                Local zero-dependency server
```

## Contributing

Issues and pull requests are welcome. Please keep the app dependency-free at runtime, and label any modelled data clearly.

## License

[MIT](LICENSE). The data belongs to its providers (adsb.lol, adsb.fi, OpenSky Network, Fintraffic/Digitraffic under CC BY 4.0, OpenStreetMap contributors under ODbL, Esri, TomTom). Please respect each provider's usage policy.
