#!/usr/bin/env node
/**
 * maplibre-gl v6 runs its tile parsing in a module worker that it normally finds next to its own file
 * (import.meta.url). Metro bundles maplibre into the app bundle, so the worker is served separately from
 * public/ and the web map calls `setWorkerUrl('/maplibre-gl-worker.mjs')`. Runs on `npm install`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules', 'maplibre-gl', 'dist', 'maplibre-gl-worker.mjs');
const dest = path.join(root, 'public', 'maplibre-gl-worker.mjs');
if (fs.existsSync(src)) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}
