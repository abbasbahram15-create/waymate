# Web demo and screenshot tools

These tools build the clickable web demo (a folder of files that needs no server of ours and no internet for
its map) and the app screenshots. The app itself does not use them.

They need Playwright with Chromium, which is not in `package.json`. Run everything from the `axiaway` folder:

```bash
npm install --no-save playwright
npx playwright install chromium
```

## Build the web demo

`WORK` can be any folder outside the project.

```bash
WORK=/tmp/axiaway-demo
mkdir -p "$WORK/map-src"

# 1. The map: styles, symbols, letters and tiles from OpenFreeMap (about 34 MB), and saved street routes.
curl -fsSL https://tiles.openfreemap.org/styles/liberty -o "$WORK/map-src/liberty.json"
curl -fsSL https://tiles.openfreemap.org/styles/dark -o "$WORK/map-src/dark.json"
node scripts/web-preview/fetch-map.mjs "$WORK/map-src" "$WORK/map"
node scripts/web-preview/fetch-routes.mjs src/services/osm/curated-places.ts src/config/app.ts "$WORK/map/routes.json"

# 2. The app, with demo data and the map from step 1.
EXPO_PUBLIC_BACKEND=demo EXPO_PUBLIC_MAP_STYLE_LIGHT=map/liberty.json EXPO_PUBLIC_MAP_STYLE_DARK=map/dark.json \
  npx expo export --platform web --clear --output-dir "$WORK/dist"

# 3. The finished page in $WORK/web-demo.
node scripts/web-preview/postprocess.mjs "$WORK/dist" "$WORK/map" "$WORK/web-demo"
```

It worked if the last line reports `"leftovers":[]`.

The page must be served by a web server; a double-click on `index.html` does not work. Any simple server will do,
for example `npx serve "$WORK/web-demo"`. To test it with clicks and pictures:

```bash
node scripts/web-preview/local-check.mjs "$WORK/web-demo" "$WORK/shots" '["text=English","text=Continue"]'
```

## Take the screenshots

```bash
node scripts/web-preview/take-screenshots.mjs "$WORK/screens-work" "$WORK/screens"   # 37 pictures, needs internet
node scripts/web-preview/make-overviews.mjs "$WORK/screens" "$WORK/overviews"         # 3 overview pictures
```

## The tools

| File | What it does |
|---|---|
| `fetch-map.mjs` | Downloads the map: all of Iraq (main roads), Baghdad (streets) and Erbil. The regions are at the top of the file. |
| `fetch-routes.mjs` | Asks the public OSRM server for the routes from central Baghdad to the places in the app's own list. |
| `postprocess.mjs` | Turns the exported app into a page that runs from any folder. |
| `local-check.mjs` | Opens the finished page under strict browser rules, clicks through it and saves pictures. |
| `take-screenshots.mjs` | Takes the 37 app screenshots with `scripts/web-check.mjs`. |
| `demo-drive-steps.mjs` | The clicks that start the demo drive, used by `take-screenshots.mjs`. |
| `make-overviews.mjs` | Puts the screenshots together into the three overview pictures. |

The map data is © OpenStreetMap contributors, with the OpenMapTiles schema, served by OpenFreeMap. Keep the credit
line on the map. OpenFreeMap and the public OSRM server are free community services: download once and keep the
files, do not run steps in a loop.
