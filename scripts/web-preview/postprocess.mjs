// Turns an `expo export --platform web` build into a page for the claude.ai viewer: the files are served
// from a folder (…/_f/v1/), so every URL becomes relative to that folder, and the router starts at "/".
// usage: node postprocess.mjs <expo export dist> <mapDir> <outDir, emptied first>
import fs from 'node:fs';
import path from 'node:path';

const [dist, mapDir, out] = process.argv.slice(2);
if (!dist || !mapDir || !out) throw new Error('usage: node postprocess.mjs <dist> <mapDir> <outDir>');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(dist, out, { recursive: true });
fs.rmSync(path.join(out, 'metadata.json'), { force: true });
fs.cpSync(mapDir, path.join(out, 'map'), { recursive: true });
// Names starting with "_" are the viewer's own: the build folder "_expo" becomes "wm".
fs.renameSync(path.join(out, '_expo'), path.join(out, 'wm'));
// Served as .js so every server gives it a JavaScript type (a module worker refuses anything else).
fs.renameSync(path.join(out, 'maplibre-gl-worker.mjs'), path.join(out, 'maplibre-gl-worker.js'));

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

// The host serves no .pbf files: map tiles and glyphs are stored as base64 text (.txt), and the page and
// the map's worker turn them back into bytes (UNPACK below) before the map reads them.
let packed = 0;
for (const dir of ['tiles', 'fonts']) {
  for (const file of walk(path.join(out, 'map', dir))) {
    if (!file.endsWith('.pbf')) continue;
    fs.writeFileSync(file.slice(0, -4) + '.txt', fs.readFileSync(file).toString('base64'));
    fs.rmSync(file);
    packed++;
  }
}
for (const name of ['liberty.json', 'dark.json']) {
  const file = path.join(out, 'map', name);
  const style = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (style.glyphs !== 'fonts/{fontstack}/{range}.pbf') throw new Error(`${name}: unexpected glyphs ${style.glyphs}`);
  style.glyphs = 'fonts/{fontstack}/{range}.txt';
  const tiles = style.sources.openmaptiles.tiles;
  if (tiles.length !== 1 || tiles[0] !== 'tiles/{z}/{x}/{y}.pbf') throw new Error(`${name}: unexpected tiles ${tiles}`);
  style.sources.openmaptiles.tiles = ['tiles/{z}/{x}/{y}.txt'];
  fs.writeFileSync(file, JSON.stringify(style));
}
const UNPACK = `/* Map tiles and glyphs are stored as base64 text, a type the host serves: give the map its bytes back. */
  var PACKED = /\\/map\\/(tiles|fonts)\\/[^?#]+\\.txt(?:[?#]|$)/;
  function unpack(url, signal) {
    return realFetch(url, { signal: signal }).then(function (res) {
      if (!res.ok) return res;
      return res.text().then(function (text) {
        var b64 = text.trim(), bytes;
        if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(b64);
        else {
          var bin = atob(b64);
          bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        }
        return new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/x-protobuf' } });
      });
    });
  }
  function signalOf(input, init) { return (init && init.signal) || (input && input.signal) || undefined; }`;
const workerFile = path.join(out, 'maplibre-gl-worker.js');
const workerCode = fs.readFileSync(workerFile, 'utf8');
const licenseEnd = workerCode.indexOf('*/\n') + 3;
if (licenseEnd < 3 || licenseEnd > 400) throw new Error('map worker: licence header not found');
fs.writeFileSync(workerFile, workerCode.slice(0, licenseEnd) + `(function () {
  var realFetch = self.fetch.bind(self);
  ${UNPACK}
  self.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    return PACKED.test(url) ? unpack(url, signalOf(input, init)) : realFetch(input, init);
  };
})();
` + workerCode.slice(licenseEnd));
let jsEdits = 0;
let serverUrlPatched = 0;
let workerPatched = 0;
for (const file of walk(path.join(out, 'wm'))) {
  if (!file.endsWith('.js')) continue;
  const before = fs.readFileSync(file, 'utf8');
  let after = before.split('"/_expo/static/').join('"wm/static/').split('"/assets/').join('"assets/');
  // Metro resolves screen chunks against the page address; after the start-up script it is "/", so
  // resolve them against the folder (<base>) instead.
  const SERVER_URL = 'url:location.origin+location.pathname}';
  if (after.includes(SERVER_URL)) { after = after.split(SERVER_URL).join('url:document.baseURI}'); serverUrlPatched++; }
  // The map's tile worker (copied from public/) sits in the folder too.
  const WORKER = "'/maplibre-gl-worker.mjs'";
  if (after.includes(WORKER)) { after = after.split(WORKER).join("new URL('maplibre-gl-worker.js',document.baseURI).href"); workerPatched++; }
  if (after !== before) { fs.writeFileSync(file, after); jsEdits += (before.length - after.length); }
}

// Screen chunks named after their routes ("[id]-….js", "+not-found-….js") get plain names, so no server
// has to agree on brackets or "+" in an address. The chunk map in the bundles names each one once.
const chunkDir = path.join(out, 'wm', 'static', 'js', 'web');
const renames = fs.readdirSync(chunkDir).map((name) => [name, name.replace(/[^A-Za-z0-9._-]/g, '')]).filter(([name, safe]) => name !== safe);
const refs = Object.fromEntries(renames.map(([name]) => [name, 0]));
for (const [, safe] of renames) if (fs.existsSync(path.join(chunkDir, safe))) throw new Error(`chunk name taken: ${safe}`);
for (const file of walk(path.join(out, 'wm')).filter((f) => f.endsWith('.js'))) {
  const before = fs.readFileSync(file, 'utf8');
  let text = before;
  for (const [name, safe] of renames) {
    const parts = text.split(`"wm/static/js/web/${name}"`);
    refs[name] += parts.length - 1;
    text = parts.join(`"wm/static/js/web/${safe}"`);
  }
  if (text !== before) fs.writeFileSync(file, text);
}
for (const [name, safe] of renames) {
  if (refs[name] !== 1) throw new Error(`chunk ${name} is named ${refs[name]} times in the bundles`);
  fs.renameSync(path.join(chunkDir, name), path.join(chunkDir, safe));
}

const BOOT = `<script>
/* Axiaway preview: the viewer serves these files from a folder. Resolve them against that folder, then
   start the app's router at "/" (its home), as on the real web app. */
(function () {
  var dir = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  document.write('<base href="' + dir.replace(/"/g, '%22') + '">');
  try { history.replaceState(history.state, '', '/' + location.hash); } catch (e) {}
  /* The routing server is out of this page's reach: answer from street routes saved with the preview
     (central Baghdad to its well-known places). Any other route fails as offline, so the app shows its
     own straight-line estimate. */
  var ROUTER = 'https://router.project-osrm.org/route/v1/driving/';
  var realFetch = window.fetch.bind(window);
  var saved = null;
  ${UNPACK}
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    if (PACKED.test(url)) return unpack(url, signalOf(input, init));
    if (url.indexOf(ROUTER) !== 0) return realFetch(input, init);
    var key = url.slice(ROUTER.length).split('?')[0];
    saved = saved || realFetch(dir + 'map/routes.json')
      .then(function (r) { return r.json(); })
      .catch(function () { saved = null; return {}; });
    return saved.then(function (routes) {
      if (!Object.prototype.hasOwnProperty.call(routes, key)) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(routes[key]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  };
})();
</script>`;
// Until the app has put its first words on screen (a few MB of script to load on a phone), a spinner in
// the app's own colours (theme tokens bg / primarySoft / primary) says it is on its way.
const LOADER_STYLE = `<style>
#wm-loading{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#F6F4EF;pointer-events:none}
#wm-loading i{width:36px;height:36px;box-sizing:border-box;border-radius:50%;border:4px solid #E6ECFD;border-top-color:#1F4FD8;animation:wm-spin .9s linear infinite}
@media (prefers-color-scheme:dark){#wm-loading{background:#0A0E1A}#wm-loading i{border-color:#1A2550;border-top-color:#3563F0}}
@media (prefers-reduced-motion:reduce){#wm-loading i{animation-duration:2.4s}}
@keyframes wm-spin{to{transform:rotate(360deg)}}
</style>`;
const LOADER = `<div id="wm-loading" aria-hidden="true"><i></i></div>
<script>
(function () {
  var root = document.getElementById('root'), spinner = document.getElementById('wm-loading');
  new MutationObserver(function (changes, watch) {
    if (!root.textContent.trim()) return;
    watch.disconnect();
    spinner.parentNode.removeChild(spinner);
  }).observe(root, { childList: true, subtree: true, characterData: true });
})();
</script>`;
const SEARCH = 'A clickable preview of Axiaway, a silent Waze-style navigation app for Iraq with live road reports and next-day taxi booking. ' +
  'Explore the map of Baghdad, report traffic, find drivers who live or work nearby, chat and agree on a ride. ' +
  'Works in English, Arabic and Kurdish (Sorani), light or dark, with demo data.';
const indexFile = path.join(out, 'index.html');
let html = fs.readFileSync(indexFile, 'utf8');
html = html.replace(/^<!doctype html>/i, '<!DOCTYPE html>');
html = html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n${BOOT}`);
if (!html.includes(BOOT)) throw new Error('could not place the start-up script');
html = html.replace('</head>', `${LOADER_STYLE}\n</head>`).replace('<div id="root"></div>', `<div id="root"></div>\n${LOADER}`);
if (!html.includes(LOADER_STYLE) || !html.includes(LOADER)) throw new Error('could not place the loading spinner');
html = html.replace(/<title>[^<]*<\/title>/, `<title>Axiaway app preview</title>\n    <meta name="claude:search" content="${SEARCH}" />`);
html = html.split('="/_expo/').join('="wm/').split('href="/favicon.ico"').join('href="favicon.ico"');
fs.writeFileSync(indexFile, html);

if (workerPatched !== 1) throw new Error(`map worker address patched ${workerPatched} times`);
if (serverUrlPatched !== 1) throw new Error(`chunk loader address patched ${serverUrlPatched} times`);
const files = walk(out);
const leftovers = files.filter((f) => /\.(js|html|css)$/.test(f)).filter((f) => /["(]\/(_expo|assets)\//.test(fs.readFileSync(f, 'utf8').replace(/`\/_expo\/loaders/g, '')));
const bytes = files.reduce((n, f) => n + fs.statSync(f).size, 0);
console.log(JSON.stringify({ packed, files: files.length, mb: +(bytes / 1048576).toFixed(1), jsCharsRemoved: jsEdits, leftovers: leftovers.map((f) => path.relative(out, f)) }));
