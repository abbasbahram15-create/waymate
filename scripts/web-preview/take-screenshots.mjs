// Takes the 37 app screenshots with scripts/web-check.mjs and collects them under their final names.
// usage: node take-screenshots.mjs <workDir> <screensDir>
// Builds the demo app once, then serves it on ports 4701-4704. The map comes from the internet.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [workArg, screensArg] = process.argv.slice(2);
if (!workArg || !screensArg) throw new Error('usage: node take-screenshots.mjs <workDir> <screensDir>');
const work = path.resolve(workArg);
const screens = path.resolve(screensArg);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_CHECK = path.join(HERE, '..', 'web-check.mjs');
const DRIVE = path.join(HERE, 'demo-drive-steps.mjs');

const RUNS = [
  { dir: 'a', port: 4701, args: ['--routes', '/,/rides,/drivers/drv-ahmed,/bookings/bk-me-ahmed,/inbox,/chat/th-ahmed,/profile,/safety', '--lang', 'en,ar,ckb', '--theme', 'light'] },
  { dir: 'a', port: 4701, args: ['--routes', '/,/rides,/chat/th-ahmed,/bookings/bk-me-ahmed', '--lang', 'en', '--theme', 'dark'] },
  { dir: 'c', port: 4702, args: ['--routes', '/rides,/driver/trips/trip-me-1-am', '--params', 'driver=1', '--lang', 'en,ar', '--theme', 'light'], rename: (n) => `driver-${n}` },
  { dir: 'd', port: 4703, args: ['--routes', '/', '--script', DRIVE, '--lang', 'en,ar', '--theme', 'light,dark'], rename: (n) => n.replace(/^home__/, 'navigate-') },
  { dir: 'e', port: 4704, args: ['--no-demo', '--params', 'wm_fresh=1', '--routes', '/', '--lang', 'en', '--theme', 'light'], rename: () => 'first-launch-language__en__light.png' },
];

function webCheck(args) {
  const r = spawnSync(process.execPath, [WEB_CHECK, ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`web-check failed: ${args.join(' ')}`);
}

fs.mkdirSync(screens, { recursive: true });
webCheck(['--out', path.join(work, 'a'), '--build-only']);
for (const dir of ['c', 'd', 'e']) {
  const copy = path.join(work, dir, 'dist');
  fs.rmSync(copy, { recursive: true, force: true });
  fs.cpSync(path.join(work, 'a', 'dist'), copy, { recursive: true });
}

const problems = [];
let count = 0;
for (const run of RUNS) {
  const out = path.join(work, run.dir);
  webCheck(['--port', String(run.port), '--out', out, '--no-build', '--scale', '2', ...run.args]);
  for (const entry of JSON.parse(fs.readFileSync(path.join(out, 'report.json'), 'utf8'))) {
    const name = path.basename(entry.shot);
    const final = run.rename ? run.rename(name) : name;
    fs.copyFileSync(entry.shot, path.join(screens, final));
    count++;
    const errors = [...entry.pageErrors, ...entry.consoleErrors];
    if (errors.length) problems.push({ shot: final, errors });
  }
}
fs.writeFileSync(path.join(work, 'problems.json'), JSON.stringify(problems, null, 2));
console.log(JSON.stringify({ screenshots: count, withErrors: problems.length, problems: path.join(work, 'problems.json') }));
