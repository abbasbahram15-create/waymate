// Precomputes OSRM routes from the app's default start (Baghdad centre, used when location is off) to the
// curated Baghdad places, keyed like the app's request ("lon,lat;lon,lat"), trimmed to the fields it reads.
// usage: node fetch-routes.mjs <curated-places.ts> <config/app.ts> <mapDir/routes.json>
import fs from 'node:fs';
const [curatedFile, configFile, outFile] = process.argv.slice(2);
if (!curatedFile || !configFile || !outFile) throw new Error('usage: node fetch-routes.mjs <curated-places.ts> <config/app.ts> <routes.json>');
const cfg = fs.readFileSync(configFile, 'utf8');
const m = cfg.match(/DEFAULT_CENTER[^{]*\{\s*latitude:\s*([0-9.]+),\s*longitude:\s*([0-9.]+)/);
const from = `${(+m[2]).toFixed(6)},${(+m[1]).toFixed(6)}`;
const places = [...fs.readFileSync(curatedFile, 'utf8').matchAll(/p\('([^']+)', 'baghdad', '[^']+', ([0-9.]+), ([0-9.]+)/g)].map((x) => ({ key: x[1], lat: +x[2], lng: +x[3] }));
const trimStep = (s) => {
  const lanes = s.intersections?.[0]?.lanes;
  const { intersections, ...rest } = s;
  return lanes ? { ...rest, intersections: [{ lanes }] } : rest;
};
const out = {};
for (const p of places) {
  const key = `${from};${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;
  const url = `https://router.project-osrm.org/route/v1/driving/${key}?steps=true&geometries=geojson&overview=full&alternatives=2&annotations=false`;
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (j.code !== 'Ok') { console.log('skip', p.key, j.code); break; }
      j.routes = j.routes.map((route) => ({ ...route, legs: route.legs.map((leg) => ({ ...leg, steps: leg.steps.map(trimStep) })) }));
      out[key] = j;
      break;
    } catch (e) { if (i === 3) console.log('fail', p.key, e.message); await new Promise((res) => setTimeout(res, 2000 * i)); }
  }
  await new Promise((res) => setTimeout(res, 1100));
}
fs.writeFileSync(outFile, JSON.stringify(out));
console.log(JSON.stringify({ from, places: places.length, routes: Object.keys(out).length, kb: Math.round(fs.statSync(outFile).size / 1024) }));
