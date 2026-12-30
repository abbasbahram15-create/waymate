// Downloads an offline copy of the OpenFreeMap map pieces the Axiaway web preview needs and writes
// map/{liberty,dark}.json (relative URLs), map/sprites, map/fonts and map/tiles/{z}/{x}/{y}.pbf.
// usage: node fetch-map.mjs <srcDir with the original liberty.json and dark.json> <mapDir>
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [srcDir, outDir] = process.argv.slice(2);
if (!srcDir || !outDir) throw new Error('usage: node fetch-map.mjs <srcDir> <mapDir>');
const HOST = 'https://tiles.openfreemap.org';
const ATTRIBUTION = [
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
  '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>',
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',
].join(' · ');
const FONTS = { 'Noto Sans Regular': 'NotoSans-Regular', 'Noto Sans Bold': 'NotoSans-Bold', 'Noto Sans Italic': 'NotoSans-Italic' };
const RANGES = [0, 256, 512, 768, 1536, 1792, 2048, 8192, 64256, 64512, 64768, 65024, 65280].map((s) => `${s}-${s + 255}`);
const REGIONS = [
  { name: 'iraq', bbox: [38.79, 29.06, 48.57, 37.38], zooms: [0, 8] },
  { name: 'baghdad', bbox: [44.22, 33.22, 44.53, 33.43], zooms: [9, 14] },
  { name: 'erbil', bbox: [43.9, 36.12, 44.12, 36.27], zooms: [9, 12] },
];
const BOUNDS = [38.79, 29.06, 48.57, 37.38];

const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (r.status === 404 || r.status === 204) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let buf = Buffer.from(await r.arrayBuffer());
      if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
      return buf;
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((res) => setTimeout(res, 1000 * i));
    }
  }
}
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };

// 1. Styles
const tilejson = JSON.parse((await get(`${HOST}/planet`)).toString());
for (const name of ['liberty', 'dark']) {
  const style = JSON.parse(fs.readFileSync(path.join(srcDir, `${name}.json`), 'utf8'));
  for (const [id, src] of Object.entries(style.sources)) if (src.type === 'raster') delete style.sources[id];
  style.layers = style.layers.filter((l) => !l.source || style.sources[l.source]);
  style.sources.openmaptiles = { type: 'vector', tiles: ['tiles/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14, bounds: BOUNDS, attribution: ATTRIBUTION };
  style.glyphs = 'fonts/{fontstack}/{range}.pbf';
  style.sprite = 'sprites/ofm';
  let json = JSON.stringify(style);
  for (const [from, to] of Object.entries(FONTS)) json = json.split(JSON.stringify(from)).join(JSON.stringify(to));
  write(path.join(outDir, `${name}.json`), json);
}
// 2. Sprites
for (const f of ['ofm.json', 'ofm.png', 'ofm@2x.json', 'ofm@2x.png']) write(path.join(outDir, 'sprites', f), await get(`${HOST}/sprites/ofm_f384/${f}`));
// 3. Glyphs
let glyphs = 0;
for (const [font, dir] of Object.entries(FONTS)) {
  if (/Italic/.test(font)) continue; // the app draws italic labels with the regular face
  for (const range of RANGES) {
    const buf = await get(`${HOST}/fonts/${encodeURIComponent(font)}/${range}.pbf`);
    if (buf && buf.length) { write(path.join(outDir, 'fonts', dir, `${range}.pbf`), buf); glyphs++; }
  }
}
// 4. Tiles
const template = tilejson.tiles[0];
const jobs = new Map();
for (const r of REGIONS) for (let z = r.zooms[0]; z <= r.zooms[1]; z++) {
  const [w, s, e, n] = r.bbox;
  for (let x = lon2x(w, z); x <= lon2x(e, z); x++) for (let y = lat2y(n, z); y <= lat2y(s, z); y++) jobs.set(`${z}/${x}/${y}`, { z, x, y });
}
let done = 0, empty = 0, bytes = 0;
const queue = [...jobs.values()];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let t; (t = queue.shift()); ) {
    const buf = await get(template.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y));
    if (!buf || !buf.length) { empty++; continue; }
    if (buf[0] !== 0x1a) throw new Error(`not a vector tile: ${t.z}/${t.x}/${t.y}`);
    write(path.join(outDir, 'tiles', String(t.z), String(t.x), `${t.y}.pbf`), buf);
    done++; bytes += buf.length;
  }
}));
console.log(JSON.stringify({ tiles: done, empty, tileMB: +(bytes / 1048576).toFixed(1), glyphs, planet: template }));
