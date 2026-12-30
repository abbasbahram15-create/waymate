// Draws the three overview pictures (2 rows of 4 phones, a title, a label under each phone) from the
// screenshots that take-screenshots.mjs collected.
// usage: node make-overviews.mjs <screensDir> <outDir>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [screensArg, outArg] = process.argv.slice(2);
if (!screensArg || !outArg) throw new Error('usage: node make-overviews.mjs <screensDir> <outDir>');
const screens = path.resolve(screensArg);
const out = path.resolve(outArg);

const SHEETS = [
  ['axiaway-1-english.png', 'Axiaway · English, light theme', [
    ['home__en__light', 'Drive (map, reports)'], ['rides__en__light', 'Rides: drivers near me'],
    ['drivers-drv-ahmed__en__light', 'Driver profile'], ['bookings-bk-me-ahmed__en__light', 'Booking status'],
    ['inbox__en__light', 'Inbox'], ['chat-th-ahmed__en__light', 'Chat with price offer'],
    ['profile__en__light', 'Profile'], ['safety__en__light', 'Safety centre (SOS)'],
  ]],
  ['axiaway-2-arabic-kurdish.png', 'Axiaway · Arabic and Kurdish (right to left)', [
    ['home__ar__light', 'Drive · Arabic'], ['rides__ar__light', 'Rides · Arabic'],
    ['chat-th-ahmed__ar__light', 'Chat · Arabic'], ['bookings-bk-me-ahmed__ar__light', 'Booking · Arabic'],
    ['home__ckb__light', 'Drive · Kurdish'], ['rides__ckb__light', 'Rides · Kurdish'],
    ['inbox__ckb__light', 'Inbox · Kurdish'], ['safety__ckb__light', 'Safety · Kurdish'],
  ]],
  ['axiaway-3-dark-navigation-driver.png', 'Axiaway · Dark theme, turn-by-turn and driver mode', [
    ['home__en__dark', 'Drive · dark'], ['chat-th-ahmed__en__dark', 'Chat · dark'],
    ['navigate-en__light', 'Navigation (demo drive)'], ['navigate-ar__dark', 'Navigation · Arabic, dark'],
    ['driver-rides__en__light', 'Driver home'], ['driver-driver-trips-trip-me-1-am__en__light', 'Driver: manage trip'],
    ['driver-rides__ar__light', 'Driver home · Arabic'], ['first-launch-language__en__light', 'First launch: language'],
  ]],
];

const PHONE = { width: 390, height: 844 };
const GAP = 32;
const LABEL = 52;
const TITLE = 120;
const COLUMNS = 4;

function sheetHtml(title, tiles) {
  const cells = tiles.map(([name, label], i) => {
    const x = GAP + (i % COLUMNS) * (PHONE.width + GAP);
    const y = TITLE + GAP + Math.floor(i / COLUMNS) * (PHONE.height + LABEL + GAP);
    const data = fs.readFileSync(path.join(screens, `${name}.png`)).toString('base64');
    return `<img src="data:image/png;base64,${data}" style="left:${x}px;top:${y}px">` +
      `<p style="left:${x + 4}px;top:${y + PHONE.height + 10}px">${label}</p>`;
  });
  return `<!DOCTYPE html><meta charset="utf-8"><style>
body{margin:0;background:#F6F4EF;font-family:'DejaVu Sans',Arial,sans-serif}
h1,p,img{position:absolute;margin:0;white-space:nowrap}
h1{left:${GAP}px;top:36px;font-size:40px;color:#162033}
p{font-size:22px;color:#3C465A}
img{width:${PHONE.width}px;height:${PHONE.height}px;outline:1px solid #D2CDC3}
</style><h1>${title}</h1>${cells.join('')}`;
}

fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [file, title, tiles] of SHEETS) {
  const rows = Math.ceil(tiles.length / COLUMNS);
  const size = { width: COLUMNS * PHONE.width + (COLUMNS + 1) * GAP, height: TITLE + rows * (PHONE.height + LABEL) + (rows + 1) * GAP };
  const page = await browser.newPage({ viewport: size });
  await page.setContent(sheetHtml(title, tiles), { waitUntil: 'load' });
  await page.screenshot({ path: path.join(out, file) });
  await page.close();
  console.log(JSON.stringify({ file, ...size }));
}
await browser.close();
