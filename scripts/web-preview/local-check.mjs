// Serves the preview folder at /_f/v1/ with a CSP like the viewer's and drives it with Playwright.
// usage: node local-check.mjs <folder> <outDir> '<json steps>' [width] [height] [scheme]
// A step is a Playwright selector to click, or type:<selector>=><text>, wait:<ms>, key:<key>, eval:<js>.
// The server uses port 5810; set PORT to change it.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [rootArg, outDir, stepsJson = '[]', W = '390', H = '844', scheme = 'light'] = process.argv.slice(2);
if (!rootArg || !outDir) throw new Error("usage: node local-check.mjs <folder> <outDir> '<json steps>' [width] [height] [scheme]");
const root = path.resolve(rootArg);
const PORT = Number(process.env.PORT) || 5810;
const steps = JSON.parse(stepsJson);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.pbf': 'application/x-protobuf', '.ico': 'image/x-icon' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:";
const misses = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.startsWith('/_f/v1/')) { misses.push(u.pathname); res.writeHead(404); return res.end(); }
  let rel = decodeURIComponent(u.pathname.slice('/_f/v1/'.length)) || 'index.html';
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { misses.push(u.pathname); res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Security-Policy': CSP });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +W, height: +H }, colorScheme: scheme });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 240)}`); });
page.on('pageerror', (e) => errors.push('uncaught: ' + String(e.stack || e).slice(0, 400)));
await page.goto(`http://localhost:${PORT}/_f/v1/`);
await page.waitForFunction(() => document.body.innerText.trim().length > 15, null, { timeout: 40000 }).catch(() => errors.push('no text'));
await page.waitForTimeout(2500);
let n = 0;
await page.screenshot({ path: `${outDir}/s${n++}.png` });
for (const s of steps) {
  try {
    if (s.startsWith('type:')) { const [sel, text] = s.slice(5).split('=>'); await page.locator(sel).first().fill(text, { timeout: 8000 }); }
    else if (s.startsWith('wait:')) await page.waitForTimeout(+s.slice(5));
    else if (s.startsWith('key:')) await page.keyboard.press(s.slice(4));
    else if (s.startsWith('eval:')) errors.push('eval: ' + JSON.stringify(await page.evaluate(s.slice(5))).slice(0, 500));
    else await page.locator(s + ' >> visible=true').first().click({ timeout: 8000 });
  } catch (e) { errors.push(`step failed: ${s}: ${String(e.message).split('\n')[0]}`); break; }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${outDir}/s${n++}.png` });
}
console.log(JSON.stringify({ url: page.url(), shots: n, misses: [...new Set(misses)].slice(0, 20), errors: errors.slice(0, 40) }, null, 1));
await browser.close();
server.close();
