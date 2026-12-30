#!/usr/bin/env node
/**
 * Renders the Axiaway app mark and writes every icon the app config points at (assets/images):
 *
 *   icon.png                      1024²  iOS icon: full-bleed lapis (iOS rounds the corners itself)
 *   android-icon-foreground.png   1024²  adaptive icon foreground: the mark, inside the 66 dp safe circle
 *   android-icon-background.png   1024²  adaptive icon background: lapis
 *   android-icon-monochrome.png   1024²  Android 13+ themed icon: the mark as a single-colour mask
 *   splash-icon.png               512²   the rounded lapis square with the mark (shown at 96 dp)
 *   favicon.png                   48²    the rounded lapis square with a bolder mark
 *
 * The mark: a saffron route line in the shape of an "A". It starts at the left foot, goes over the top
 * and ends at the right foot in a destination dot (a sand ring around a saffron centre); a crossbar
 * completes the letter. Colours come from `src/theme/tokens.ts` (light palette).
 *
 * Usage: node scripts/make-icons.mjs [--out <dir>]   (default: assets/images)
 * Needs Playwright with Chromium (as scripts/web-check.mjs).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const outIndex = argv.indexOf('--out');
  return { out: path.resolve(ROOT, outIndex >= 0 ? argv[outIndex + 1] : 'assets/images') };
}

/** The light palette of src/theme/tokens.ts (hex colours only). */
function readPalette() {
  const source = fs.readFileSync(path.join(ROOT, 'src/theme/tokens.ts'), 'utf8');
  const block = /\blight:\s*\{([\s\S]*?)\n\s*\},/.exec(source);
  if (!block) throw new Error('Could not find the light palette in src/theme/tokens.ts');
  const colors = {};
  for (const [, key, hex] of block[1].matchAll(/(\w+):\s*'(#[0-9A-Fa-f]{6})'/g)) colors[key] = hex;
  for (const key of ['primary', 'accent', 'bg']) {
    if (!colors[key]) throw new Error(`Missing ${key} in the light palette`);
  }
  return { lapis: colors.primary, saffron: colors.accent, sand: colors.bg };
}

/** Mixes two #RRGGBB colours (t = 0 → a, 1 → b). */
function mix(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

// ── The mark, in mark units (the A is about 2 units wide and high) ─────────────────────────────────
/** The route: left foot, top, destination. The dot stands on the same baseline as the left foot. */
const ROUTE = [
  [-0.95, 0.97],
  [0.0, -1.05],
  [0.88, 0.82],
];
/** The crossbar has to touch both legs: an open "Λ" reads as ٨, the digit 8 in Arabic and Kurdish. */
const CROSSBAR = [
  [-0.59, 0.2],
  [0.59, 0.2],
];
/** How far before and after each bend the curve starts (rounded road bends, not sharp corners). */
const BEND = 0.2;
const LINE_WIDTH = 0.27;
/** Thinner than the route, like a side street: the route stays the main line and the dot has room. */
const CROSSBAR_WIDTH = 0.21;
/** Destination: a sand ring around a saffron centre. */
const DOT_RING = 0.31;
const DOT_CORE = 0.165;
/** Where the mark looks centred: below the middle of its height, as an A is heavier at its feet. */
const CENTER = [0.05, 0.15];

function roundedPath(points, bend) {
  const at = (p, q, d) => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [p[0] + ((q[0] - p[0]) * d) / len, p[1] + ((q[1] - p[1]) * d) / len];
  };
  const fmt = (p) => `${p[0].toFixed(4)} ${p[1].toFixed(4)}`;
  let d = `M ${fmt(points[0])}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const before = at(points[i], points[i - 1], bend);
    const after = at(points[i], points[i + 1], bend);
    d += ` L ${fmt(before)} Q ${fmt(points[i])} ${fmt(after)}`;
  }
  return `${d} L ${fmt(points[points.length - 1])}`;
}

const ROUTE_PATH = roundedPath(ROUTE, BEND);
const CROSSBAR_PATH = roundedPath(CROSSBAR, BEND);
const END = ROUTE[ROUTE.length - 1];

/** The width of the mark and its farthest point from CENTER (for round masks), with line width and dot. */
function markExtent() {
  const discs = [...ROUTE.map(([x, y]) => [x, y, LINE_WIDTH / 2]), [...END, DOT_RING]];
  const xs = discs.flatMap(([x, , r]) => [x - r, x + r]);
  return {
    width: Math.max(...xs) - Math.min(...xs),
    radius: Math.max(...discs.map(([x, y, r]) => Math.hypot(x - CENTER[0], y - CENTER[1]) + r)),
  };
}

const EXTENT = markExtent();

/** The crossbar and the route in one colour. */
function linesSvg(color, lineScale) {
  return `
    <g fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round">
      <path d="${CROSSBAR_PATH}" stroke-width="${CROSSBAR_WIDTH * lineScale}" />
      <path d="${ROUTE_PATH}" stroke-width="${LINE_WIDTH * lineScale}" />
    </g>`;
}

/**
 * The mark centred at (cx, cy) with `unit` px per mark unit.
 * `mono`: one colour, no shadow (themed icons); the ring gap is cut out so the dot still reads.
 */
function markSvg({ cx, cy, unit, colors, mono = false, lineScale = 1 }) {
  const tx = cx - CENTER[0] * unit;
  const ty = cy - CENTER[1] * unit;
  const transform = `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${unit.toFixed(3)})`;
  if (mono) {
    const ink = colors.ink;
    return `
      <g transform="${transform}">
        <mask id="ring">
          <rect x="-3" y="-3" width="6" height="6" fill="white" />
          <circle cx="${END[0]}" cy="${END[1]}" r="${(DOT_CORE + (DOT_RING - DOT_CORE) * 0.45).toFixed(4)}" fill="black" />
        </mask>
        <g mask="url(#ring)">
          ${linesSvg(ink, lineScale)}
          <circle cx="${END[0]}" cy="${END[1]}" r="${DOT_RING}" fill="${ink}" />
        </g>
        <circle cx="${END[0]}" cy="${END[1]}" r="${DOT_CORE}" fill="${ink}" />
      </g>`;
  }
  return `
    <g transform="${transform}">
      ${linesSvg(colors.saffron, lineScale)}
      <circle cx="${END[0]}" cy="${END[1]}" r="${DOT_RING}" fill="${colors.sand}" />
      <circle cx="${END[0]}" cy="${END[1]}" r="${DOT_CORE}" fill="${colors.saffron}" />
    </g>`;
}

/** A gentle diagonal lapis gradient (lighter at the top start). */
function defs({ colors }) {
  return `
    <defs>
      <linearGradient id="lapis" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${mix(colors.lapis, '#FFFFFF', 0.1)}" />
        <stop offset="1" stop-color="${mix(colors.lapis, '#000000', 0.16)}" />
      </linearGradient>
    </defs>`;
}

function svgDoc(size, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;
}

/** Each output: file name, pixel size and SVG. */
function outputs(colors) {
  const icons = [];

  // iOS: full bleed (no transparent corners; the system applies its own mask).
  {
    const size = 1024;
    const unit = (size * 0.6) / EXTENT.width;
    icons.push({
      file: 'icon.png',
      size,
      svg: svgDoc(size, `${defs({ colors })}<rect width="${size}" height="${size}" fill="url(#lapis)" />${markSvg({ cx: size / 2, cy: size / 2, unit, colors })}`),
    });
  }

  // Android adaptive icon: a 108 dp canvas of which launchers show the middle 72 dp (cut to their mask
  // shape; the 66 dp circle always shows). The mark takes the same share of the visible icon as on iOS.
  {
    const size = 1024;
    const visible = (size * 72) / 108;
    const safeRadius = (size * 66) / 108 / 2;
    const unit = Math.min((visible * 0.64) / EXTENT.width, (safeRadius * 0.94) / EXTENT.radius);
    icons.push({
      file: 'android-icon-foreground.png',
      size,
      svg: svgDoc(size, `${defs({ colors })}${markSvg({ cx: size / 2, cy: size / 2, unit, colors })}`),
    });
    icons.push({
      file: 'android-icon-background.png',
      size,
      svg: svgDoc(size, `${defs({ colors })}<rect width="${size}" height="${size}" fill="url(#lapis)" />`),
    });
    icons.push({
      file: 'android-icon-monochrome.png',
      size,
      svg: svgDoc(size, markSvg({ cx: size / 2, cy: size / 2, unit, colors: { ink: '#FFFFFF' }, mono: true })),
    });
  }

  // Rounded squares: splash (shown at 96 dp on sand or night) and favicon (bolder line for 48 px).
  const tile = (size, markShare, lineScale) => {
    const radius = size * 0.225;
    const unit = (size * markShare) / EXTENT.width;
    return svgDoc(
      size,
      `${defs({ colors })}<rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="url(#lapis)" />${markSvg({ cx: size / 2, cy: size / 2, unit, colors, lineScale })}`,
    );
  };
  icons.push({ file: 'splash-icon.png', size: 512, svg: tile(512, 0.6, 1) });
  icons.push({ file: 'favicon.png', size: 48, svg: tile(48, 0.75, 1.15) });

  return icons;
}

async function main() {
  const { out } = parseArgs(process.argv.slice(2));
  fs.mkdirSync(out, { recursive: true });
  const colors = readPalette();
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const icon of outputs(colors)) {
      await page.setViewportSize({ width: icon.size, height: icon.size });
      await page.setContent(
        `<!doctype html><html><body style="margin:0;background:transparent">${icon.svg}</body></html>`,
      );
      const target = path.join(out, icon.file);
      await page.locator('svg').screenshot({ path: target, omitBackground: true });
      console.log(`[make-icons] ${icon.file} ${icon.size}×${icon.size}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
