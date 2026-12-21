# Overpass

A free satellite overpass calculator. Tap a point or draw an area on the map, pick a period, and see when Sentinel-1, Sentinel-2, Landsat 8, Landsat 9 and NISAR pass over it, ahead or in the past. Each pass shows its time, orbit or path, angles, sun height, how much of the area it covers, and its swath on the map. Sentinel-1 and Sentinel-2 passes are checked against ESA's published acquisition plans.

It works on phones and computers. In Chrome, use "Install app" to add it to your apps list. After the first visit it also works offline.

## How it works

The satellites fly exact repeat ground tracks: 12 days for Sentinel-1 and NISAR, 10 for Sentinel-2, 16 for Landsat. `engine.js` holds a track model fitted to archive scenes from late 2026. In a check against 25 scenes from 2014 to 2026, every computed pass fell within the scene's recorded time or within 10 seconds of it. Swath edges are good to about 5 km.

`plans.csv` holds ESA's Sentinel-1 and Sentinel-2 acquisition plans: the last 40 days and everything planned ahead, about two to three weeks.

## Updating ESA's plans

Browsers can't read ESA's plan files directly, so a GitHub Actions workflow does it.

- In the app: open "ESA's acquisition plans" and press "Update plans on GitHub". If you tick "Ask me on this device", the app asks you when the plans are over 8 days old, which means the weekly update did not run.
- On GitHub: Actions, then "Update plans and publish", then "Run workflow".

The plans update automatically every Monday, and whenever someone runs the workflow. A run takes about 3 minutes. It downloads about 100 MB from sentinels.copernicus.eu, rebuilds `plans.csv` and publishes the site. If ESA's files can't be read, the run fails and the site keeps its last good plans. GitHub emails you about failed runs.

The workflow also checks that each Sentinel satellite still starts its acquisitions where `engine.js` predicts. If one has been moved to a new orbit, the run shows an "Orbit changed?" warning, and the model in `engine.js` needs refitting for it.

The weekly schedule is the `cron` line in `.github/workflows/update-plans.yml`. GitHub pauses scheduled runs in a public repository after 60 days without any commits, and emails a warning first. Re-enable it on the Actions tab; the button keeps working either way.

## Setup

1. Settings, Pages: set "Source" to "GitHub Actions".
2. Push to `main`, or run the workflow. The site appears at `https://<user>.github.io/<repo>/`.

## Changing the code

Edit the files in the repository root and push to `main`. Every publish refreshes the offline copy, because the workflow stamps a new version into `sw.js`.

To try it locally, run `python3 -m http.server` in the repository folder and open http://localhost:8000.

## Licence

The code written for this project is under the MIT licence: see `LICENSE`. Bundled libraries, the font and the data keep their own licences: see `THIRD-PARTY-NOTICES.md`.

## Data and credits

- Acquisition plans: ESA / Copernicus, from https://sentinels.copernicus.eu
- Coastlines, lakes, rivers and borders: Natural Earth (public domain)
- Place names: GeoNames (CC BY 4.0), via the all-the-cities package
- proj4js 2.23.0 (MIT), for shapefiles in other coordinate systems
- Leaflet 1.9.4 (BSD-2-Clause, © Volodymyr Agafonkin), geojson-vt 3.2.1 (ISC, © Mapbox) and topojson-client 3.1.0 (ISC, © Michael Bostock), bundled in `lib.js`
- Archivo font (SIL Open Font License, see `fonts/OFL.txt`)

Full licence texts are in `THIRD-PARTY-NOTICES.md`.

The app keeps your point or area in your browser. To look up weather and archive scenes, it sends their coordinates to Open-Meteo, Earth Search (Element 84) and ASF. Weather data: Open-Meteo.com (CC BY 4.0).
