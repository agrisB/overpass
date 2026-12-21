# Overpass

A free satellite overpass calculator. Tap a point or draw an area on the map, pick a period, and see when Sentinel-1, Sentinel-2, Landsat 8, Landsat 9 and NISAR pass over it, ahead or in the past. Each pass shows its time, orbit or path, angles, sun height, how much of the area it covers, and its swath on the map. Sentinel-1 and Sentinel-2 passes are checked against ESA's published acquisition plans. Past passes are looked up in the image archives, every pass shows the weather at that time, and any view can be shared as a link.

It works on phones and computers. In Chrome, use "Install app" to add it to your apps list. After the first visit it also works offline.

## How it works

The satellites fly exact repeat ground tracks: 12 days for Sentinel-1 and NISAR, 10 for Sentinel-2, 16 for Landsat. `engine.js` holds a track model fitted to archive scenes from late 2026. In a check against 25 scenes from 2014 to 2026, every computed pass fell within the scene's recorded time or within 10 seconds of it. Swath edges are good to about 5 km.

`plans.csv` holds ESA's Sentinel-1 and Sentinel-2 acquisition plans: the last 40 days and everything planned ahead, about two to three weeks.

## Archive check for past passes

For passes in the past, the app looks for the actual scenes:

- Sentinel-2 and Landsat 8/9: Earth Search by Element 84, in the Level-2 collections `sentinel-2-l2a` and `landsat-c2-l2`
- Sentinel-1 (GRD products) and NISAR (GCOV and RSLC products): the ASF archive

A scene counts as the pass when its time is within 5 minutes of the computed pass (Sentinel-2, Landsat), or when the pass falls between the scene's start and stop times, give or take 2 minutes (Sentinel-1, NISAR). The pass then shows "In archive" with the scene names, the cloud cover the archive reports, and a quicklook where a public one exists.

A pass with no matching scene shows "Not in archive yet" while it is new (3 days for Sentinel-1 and Sentinel-2, 14 days for NISAR, 21 days for Landsat), and "Not in archive" after that.

Two cases are not marked as missing:

- Landsat passes with the sun below about 15°. USGS makes no Level-2 product then, and only Level-2 can be searched from a browser, so these keep their predicted status with a note.
- Large areas over long periods. The app reads up to 12 pages of 500 scenes from Earth Search and 5,000 scenes from ASF. If there are more, passes without a found scene keep their predicted status and a note suggests a shorter period.

## Weather

Each pass shows three values for the point, or for the centre of the area, from [Open-Meteo](https://open-meteo.com):

- **Cloud cover** at the pass time, in %, interpolated between the hourly values
- **Rain or snow** in the three hours before the pass, in mm: the sum of the three hourly values ending at the full hour nearest the pass
- **Air temperature** at 2 m at the pass time, in °C, interpolated between the hourly values

Optical passes list cloud cover first. Radar passes list temperature first, and also flag "surface likely wet" (0.5 mm or more in the three hours) and "below freezing", since both change the radar signal.

### Which weather models are used

The app does not ask for a particular model. It uses Open-Meteo's default, "Best match", which combines several models. The details below are from Open-Meteo's documentation as of December 2026 and may change.

**Upcoming passes, up to 16 days ahead**, come from the [Forecast API](https://open-meteo.com/en/docs). For each variable and hour, Best match uses the highest-resolution model that covers the place and fills the rest from coarser models. For Europe these include:

- DMI HARMONIE AROME: 2 km, about 2.5 days ahead, updated every 3 hours, covering central and northern Europe up to Iceland
- DWD ICON-EU: for the parts of Europe without a national model; the ICON models run at 2.1–13 km and up to 7.5 days ahead

Beyond the range of the regional models, only global models are used. Open-Meteo's documentation does not say which regional model covers a given place such as Riga, and the response does not name the model used. So a 16-day list mixes models: cloud cover two days ahead and twelve days ahead can come from different models with different skill. Forecasts beyond about a week are rough.

**Past passes up to 92 days old** also come from the Forecast API. These are archived forecasts, meaning the first hours of earlier forecast runs from the same models, not observations.

**Older passes** come from the [Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api). Its Best match blends:

- ECMWF IFS: 9 km, from 2017, updated every 6 hours
- ERA5: about 25 km (0.25°), from 1940, with a 5-day delay
- ERA5-Land: about 11 km (0.1°), from 1950, with a 5-day delay

None of these values are station measurements. Of the three, cloud cover is the least reliable.

### Limits

Open-Meteo's free API is for non-commercial use and has call limits (under 10,000 calls a day). If Open-Meteo refuses or can't be reached, the pass says "Weather could not be loaded just now" and the app tries again on the next change. Forecast values saved in an export do not update afterwards.

## Sharing a view

"Share this view" copies a link to the current view, or opens the share menu on a phone. The link keeps the point or area, the dates, which satellites are shown and the time zone setting, in the part after `#`:

- `p=56.9500,24.1100` for a point, or `a=lat,lon;lat,lon;…` for an area (up to 150 corners)
- `t=n7`, `n14`, `n30` or `p30` for a preset period, or `f=2026-11-01&u=2026-11-20` for dates
- `s=S2,L8` to show only some satellites (`S1`, `S2`, `L8`, `L9`, `NI`)
- `utc=1` to show times in UTC

A link overrides the point and settings saved in the browser.

## Exports

"Copy table" and "CSV" give one row per pass with the time, status, track, angles, coverage and sun height, plus `archive` (scene names found), `archive_cloud_pct`, `cloud_pct`, `precip_3h_mm` and `temp_c`. Cells stay empty where there is no value. "Calendar" saves the expected and planned passes as an .ics file.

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
- Archive searches: Earth Search by Element 84 (Sentinel-2, Landsat) and the ASF DAAC (Sentinel-1, NISAR)
- Weather data: Open-Meteo.com (CC BY 4.0)
- Coastlines, lakes, rivers and borders: Natural Earth (public domain)
- Place names: GeoNames (CC BY 4.0), via the all-the-cities package
- proj4js 2.23.0 (MIT), for shapefiles in other coordinate systems
- Leaflet 1.9.4 (BSD-2-Clause, © Volodymyr Agafonkin), geojson-vt 3.2.1 (ISC, © Mapbox) and topojson-client 3.1.0 (ISC, © Michael Bostock), bundled in `lib.js`
- Archivo font (SIL Open Font License, see `fonts/OFL.txt`)

Full licence texts are in `THIRD-PARTY-NOTICES.md`.

The app keeps your point or area in your browser. To look up weather and archive scenes, it sends their coordinates to Open-Meteo, Earth Search (Element 84) and ASF.
