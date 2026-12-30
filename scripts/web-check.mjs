#!/usr/bin/env node
/**
 * Visual + console check of the web build.
 *
 *   node scripts/web-check.mjs --port 4101 --out /tmp/wm-f1 --routes "/,/rides" \
 *        [--lang en,ar,ckb] [--theme light,dark] [--params "driver=1"] [--no-demo] \
 *        [--no-build] [--wait 3000] [--size 390x844] [--scale 1] [--script ./my-steps.mjs]
 *
 * 1. Builds the app once with `expo export --platform web` into <out>/dist (skip with --no-build).
 * 2. Serves <out>/dist on 127.0.0.1:<port> (SPA fallback to index.html).
 * 3. For every route × language × theme opens  <route>?wm_demo=1&lang=<l>&theme=<t>[&params]
 *    in a fresh Chromium context (phone viewport, Baghdad time zone and geolocation),
 *    optionally runs --script's `export default async function (page, ctx)`, waits, and saves
 *    <out>/shots/<route>__<lang>__<theme>.png.
 * 4. Writes <out>/report.json with console errors, page errors and failed requests per shot,
 *    prints a summary, and exits 0 (read the report; it is informational).
 *
 * Use your own port (ARCHITECTURE §9) so parallel agents do not collide.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const args = { lang: 'en', theme: 'light', wait: 3000, size: '390x844', scale: 1, build: true, demo: true, params: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--port') args.port = Number(next());
    else if (a === '--out') args.out = path.resolve(next());
    else if (a === '--routes') args.routes = next();
    else if (a === '--lang') args.lang = next();
    else if (a === '--theme') args.theme = next();
    else if (a === '--params') args.params = next();
    else if (a === '--wait') args.wait = Number(next());
    else if (a === '--size') args.size = next();
    else if (a === '--scale') args.scale = Number(next());
    else if (a === '--script') args.script = path.resolve(next());
    else if (a === '--no-build') args.build = false;
    else if (a === '--no-demo') args.demo = false;
    else if (a === '--build-only') args.buildOnly = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.out) throw new Error('--out <dir> is required');
  if (!args.buildOnly && (!args.port || !args.routes)) throw new Error('--port and --routes are required');
  return args;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

function serve(dir, port) {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(dir, urlPath);
    if (!file.startsWith(dir)) {
      res.writeHead(403).end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const html = path.join(dir, urlPath, 'index.html');
      file = fs.existsSync(html) ? html : path.join(dir, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function build(out) {
  const dist = path.join(out, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  const tmp = path.join(out, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  console.log(`[web-check] building web app into ${dist} …`);
  const started = Date.now();
  const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', dist], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    // Own temp dir per output folder: parallel agents must not share one Metro cache.
    env: { ...process.env, EXPO_PUBLIC_BACKEND: 'demo', CI: '1', EXPO_NO_TELEMETRY: '1', TMPDIR: tmp },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const log = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  fs.writeFileSync(path.join(out, 'build.log'), log);
  if (r.status !== 0) {
    console.error(log.split('\n').slice(-60).join('\n'));
    console.error(`[web-check] BUILD FAILED (full log: ${path.join(out, 'build.log')})`);
    process.exit(1);
  }
  console.log(`[web-check] build ok in ${Math.round((Date.now() - started) / 1000)} s`);
}

const LOCALES = { en: 'en-US', ar: 'ar-IQ', ckb: 'ckb-IQ' };
/** Near Tahrir Square, Baghdad. */
const GEO = { latitude: 33.3152, longitude: 44.414, accuracy: 20 };

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(args.out, { recursive: true });
  if (args.build) build(args.out);
  if (args.buildOnly) return;
  const dist = path.join(args.out, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`No build in ${dist}; run without --no-build`);

  const server = await serve(dist, args.port);
  const { chromium } = require('playwright');
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    ...(proxy ? { proxy: { server: proxy, bypass: '127.0.0.1,localhost' } } : {}),
  });
  const userScript = args.script ? (await import(pathToFileURL(args.script).href)).default : null;
  const [width, height] = args.size.split('x').map(Number);
  const shotsDir = path.join(args.out, 'shots');
  fs.mkdirSync(shotsDir, { recursive: true });

  const routes = args.routes.split(',').map((r) => r.trim()).filter(Boolean);
  const langs = args.lang.split(',').map((l) => l.trim());
  const themes = args.theme.split(',').map((t) => t.trim());
  const report = [];

  for (const route of routes) {
    for (const lang of langs) {
      for (const theme of themes) {
        const context = await browser.newContext({
          viewport: { width, height },
          deviceScaleFactor: args.scale,
          locale: LOCALES[lang] ?? 'en-US',
          colorScheme: theme === 'dark' ? 'dark' : 'light',
          timezoneId: 'Asia/Baghdad',
          geolocation: GEO,
          permissions: ['geolocation'],
          hasTouch: true,
          isMobile: true,
        });
        const page = await context.newPage();
        const entry = { route, lang, theme, consoleErrors: [], pageErrors: [], failedRequests: [] };
        page.on('console', (msg) => {
          if (msg.type() === 'error') entry.consoleErrors.push(msg.text().slice(0, 500));
        });
        page.on('pageerror', (err) => entry.pageErrors.push(String(err?.stack ?? err).slice(0, 1500)));
        page.on('requestfailed', (req) => {
          const failure = req.failure()?.errorText ?? '';
          if (!failure.includes('ERR_ABORTED')) entry.failedRequests.push(`${failure} ${req.url().slice(0, 200)}`);
        });
        const sep = route.includes('?') ? '&' : '?';
        const query = [args.demo ? 'wm_demo=1' : '', `lang=${lang}`, `theme=${theme}`, args.params].filter(Boolean).join('&');
        const url = `http://127.0.0.1:${args.port}${route}${sep}${query}`;
        try {
          await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
          if (userScript) await userScript(page, { route, lang, theme, url });
          await page.waitForTimeout(args.wait);
        } catch (e) {
          entry.pageErrors.push(`navigation/script failed: ${String(e?.message ?? e).slice(0, 500)}`);
        }
        const slug = route.replace(/^\//, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home';
        entry.shot = path.join(shotsDir, `${slug}__${lang}__${theme}.png`);
        await page.screenshot({ path: entry.shot }).catch((e) => entry.pageErrors.push(`screenshot failed: ${e.message}`));
        entry.finalUrl = page.url();
        report.push(entry);
        const problems = entry.consoleErrors.length + entry.pageErrors.length;
        console.log(`[web-check] ${route} ${lang} ${theme} → ${entry.shot}${problems ? `  (${problems} errors)` : ''}`);
        await context.close();
      }
    }
  }

  await browser.close();
  server.close();
  fs.writeFileSync(path.join(args.out, 'report.json'), JSON.stringify(report, null, 2));
  const withErrors = report.filter((r) => r.consoleErrors.length || r.pageErrors.length);
  console.log(`[web-check] ${report.length} screenshots, ${withErrors.length} with errors. Report: ${path.join(args.out, 'report.json')}`);
  for (const r of withErrors) {
    console.log(`  ✗ ${r.route} ${r.lang} ${r.theme}`);
    for (const e of [...r.pageErrors, ...r.consoleErrors].slice(0, 5)) console.log(`      ${e.split('\n')[0]}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
