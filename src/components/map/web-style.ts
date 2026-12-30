/**
 * Web base map (maplibre-gl + OpenFreeMap vector styles), retuned at load time toward the Axiaway palette:
 * warm sand land (dark: deep navy), lapis water, white streets with soft saffron highways, quiet POIs, and
 * labels in the app language. Pure functions, so they are unit-tested without a browser.
 */
import type { ExpressionSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';

import { OSM_SERVICES } from '@/config/app';
import type { LanguageCode } from '@/services/types';
import type { ColorScheme } from '@/theme/tokens';

/** Sources and layers added by <AppMap> start with this prefix (they survive theme switches). */
export const OVERLAY_PREFIX = 'wm-';
/**
 * An invisible layer between the base map's geometry and its labels. <AppMap> inserts its overlays right
 * below it: routes cover roads and bridges, while street and place names stay readable on top.
 */
export const OVERLAY_SLOT_ID = 'axiaway-overlay-slot';

export interface WebMapPalette {
  land: string;
  landuse: string;
  landuseOther: string;
  park: string;
  wood: string;
  grass: string;
  sand: string;
  ice: string;
  water: string;
  waterway: string;
  building: string;
  buildingOutline: string;
  aeroway: string;
  runway: string;
  roadMinor: string;
  roadMinorCasing: string;
  roadMajor: string;
  roadMajorCasing: string;
  roadHighway: string;
  roadHighwayCasing: string;
  roadMotorway: string;
  roadMotorwayCasing: string;
  path: string;
  rail: string;
  boundary: string;
  placeLabel: string;
  placeLabelMinor: string;
  roadLabel: string;
  roadLabelHalo: string;
  waterLabel: string;
  poiLabel: string;
  labelHalo: string;
  poiIconOpacity: number;
}

export const webMapPalettes: Record<ColorScheme, WebMapPalette> = {
  light: {
    land: '#F4F1EA',
    landuse: '#EFEBE2',
    landuseOther: '#EAE5D9',
    park: '#DCE7CF',
    wood: '#D6E3C9',
    grass: '#E2EAD4',
    sand: '#F0E7CF',
    ice: '#EEF2F3',
    water: '#BCD0F5',
    waterway: '#A9C2F0',
    building: '#E7E2D7',
    buildingOutline: '#DAD3C5',
    aeroway: '#E9E5DC',
    runway: '#F8F6F1',
    roadMinor: '#FFFFFF',
    roadMinorCasing: '#E3DBCC',
    roadMajor: '#FFFFFF',
    roadMajorCasing: '#D8CCB3',
    roadHighway: '#FCE5AE',
    roadHighwayCasing: '#E9C477',
    roadMotorway: '#F9D27E',
    roadMotorwayCasing: '#DFA841',
    path: '#FFFFFF',
    rail: '#CEC7B8',
    boundary: '#ABA496',
    placeLabel: '#2B303B',
    placeLabelMinor: '#5B6170',
    roadLabel: '#5B6170',
    roadLabelHalo: '#FFFFFF',
    waterLabel: '#2C4A9E',
    poiLabel: '#8A8F9C',
    labelHalo: '#F6F4EF',
    poiIconOpacity: 0.55,
  },
  dark: {
    land: '#0E1322',
    landuse: '#111727',
    landuseOther: '#121A2B',
    park: '#10241F',
    wood: '#0F221E',
    grass: '#11231F',
    sand: '#14192A',
    ice: '#141A2B',
    water: '#0C1B40',
    waterway: '#13285A',
    building: '#151C2F',
    buildingOutline: '#1B2338',
    aeroway: '#131A2C',
    runway: '#1D2540',
    roadMinor: '#1D243A',
    roadMinorCasing: '#141A2D',
    roadMajor: '#262F4C',
    roadMajorCasing: '#181F35',
    roadHighway: '#3F3421',
    roadHighwayCasing: '#2A2315',
    roadMotorway: '#4E401D',
    roadMotorwayCasing: '#302710',
    path: '#232B44',
    rail: '#283049',
    boundary: '#3A4466',
    placeLabel: '#C7CDDC',
    placeLabelMinor: '#8C94AB',
    roadLabel: '#8C94AB',
    roadLabelHalo: '#0A0E1A',
    waterLabel: '#5B7BC9',
    poiLabel: '#646D88',
    labelHalo: '#0A0E1A',
    poiIconOpacity: 0.4,
  },
};

const OPENFREEMAP_HOST = 'tiles.openfreemap.org';
const ATTRIBUTION_HTML = [
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>',
  '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>',
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',
].join(' · ');

/** Layers that only add noise on a navigation map. */
const HIDDEN_LAYER_TYPES = new Set<LayerSpecification['type']>(['raster', 'hillshade', 'fill-extrusion', 'color-relief']);
/** POI layers that only start this deep are low-importance (shops, benches...): hidden. */
const MINOR_POI_MIN_ZOOM = 16;
/**
 * Side streets, service roads, tracks and paths are named from this zoom, as in "liberty"; "dark" names
 * every street at every zoom, which fills a town-wide view with house-numbering names ("143-8").
 */
const MINOR_STREET_NAME_MIN_ZOOM = 15;
const MINOR_STREET_CLASSES = ['minor', 'service', 'track', 'path'];
/** Names are never drawn smaller than this (px): "dark" prints street and place names at 10 px. */
const MIN_NAME_TEXT_SIZE = 12;
const ITALIC_FONT = /Italic/;
const RTL_LANGUAGES_SET = new Set<LanguageCode>(['ar', 'ckb']);

/** A URL with a scheme (`https:`, `blob:`...), as opposed to a path relative to the page or style. */
const ABSOLUTE_URL = /^[a-z][a-z\d+.-]*:/iu;

/**
 * The style to load. A relative value (a style shipped next to the web build, as in the offline preview)
 * is resolved against the page, since MapLibre needs absolute URLs.
 */
export function webMapStyleUrl(scheme: ColorScheme): string {
  const url = scheme === 'dark' ? OSM_SERVICES.webMapStyleDark : OSM_SERVICES.webMapStyleLight;
  return typeof document === 'undefined' || ABSOLUTE_URL.test(url) ? url : new URL(url, document.baseURI).href;
}

/**
 * Resolves a glyph, sprite or tile URL of a style against the style's own URL. MapLibre placeholders such
 * as `{z}` or `{fontstack}` stay as they are (URL parsing would percent-encode the braces).
 */
export function resolveStyleUrl(url: string, base: string): string {
  if (ABSOLUTE_URL.test(url)) return url;
  const brace = url.indexOf('{');
  if (brace === -1) return new URL(url, base).href;
  return new URL(url.slice(0, brace) || './', base).href + url.slice(brace);
}

/**
 * Label expression for place and street names. OpenMapTiles has `name:ar` but no `name:ckb`; in the
 * Kurdistan Region the local `name` is usually Kurdish, elsewhere Arabic, both readable for Sorani users.
 */
export function localizedNameExpression(language: LanguageCode): ExpressionSpecification {
  switch (language) {
    case 'ar':
      return ['coalesce', ['get', 'name:ar'], ['get', 'name'], ['get', 'name:latin']];
    case 'ckb':
      return ['coalesce', ['get', 'name:ckb'], ['get', 'name'], ['get', 'name:ar'], ['get', 'name:latin']];
    default:
      return ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']];
  }
}

export interface WebStyleOptions {
  scheme: ColorScheme;
  language: LanguageCode;
  /** The style's own URL: relative glyph, sprite and tile URLs in the style are resolved against it. */
  baseUrl?: string;
}

type RoadKind = 'motorway' | 'highway' | 'major' | 'minor' | 'path' | 'rail' | 'pier';

function roadKind(id: string): RoadKind {
  if (/rail/.test(id)) return 'rail';
  if (/pier/.test(id)) return 'pier';
  if (/path|pedestrian|footway|cycleway|steps/.test(id)) return 'path';
  if (/motorway/.test(id) && !/link/.test(id)) return 'motorway';
  if (/trunk|primary/.test(id)) return 'highway';
  if (/secondary|tertiary|major|link/.test(id)) return 'major';
  return 'minor';
}

function roadColor(id: string, p: WebMapPalette): string {
  const kind = roadKind(id);
  const casing = /casing/.test(id);
  switch (kind) {
    case 'rail':
      return /dashline/.test(id) ? p.land : p.rail;
    case 'pier':
      return p.land;
    case 'path':
      return casing ? p.roadMinorCasing : p.path;
    case 'motorway':
      return casing ? p.roadMotorwayCasing : p.roadMotorway;
    case 'highway':
      return casing ? p.roadHighwayCasing : p.roadHighway;
    case 'major':
      return casing ? p.roadMajorCasing : p.roadMajor;
    default:
      return casing ? p.roadMinorCasing : p.roadMinor;
  }
}

function areaColor(id: string, sourceLayer: string, p: WebMapPalette): string | null {
  if (sourceLayer === 'water') return p.water;
  if (sourceLayer === 'park' || /park/.test(id)) return p.park;
  if (sourceLayer === 'building') return p.building;
  if (sourceLayer === 'aeroway') return p.aeroway;
  if (sourceLayer === 'transportation') return /pier/.test(id) ? p.land : null;
  if (/wood|forest/.test(id)) return p.wood;
  if (/grass|farmland|scrub|meadow|pitch|track/.test(id)) return p.grass;
  if (/sand|beach/.test(id)) return p.sand;
  if (/ice|glacier/.test(id)) return p.ice;
  if (/residential/.test(id)) return p.landuse;
  if (sourceLayer === 'landuse' || sourceLayer === 'landcover') return p.landuseOther;
  return null;
}

function hide(layer: LayerSpecification): LayerSpecification {
  return { ...layer, layout: { ...layer.layout, visibility: 'none' } } as LayerSpecification;
}

function sourceLayerOf(layer: LayerSpecification): string {
  return 'source-layer' in layer && typeof layer['source-layer'] === 'string' ? layer['source-layer'] : '';
}

function isFontList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((f) => typeof f === 'string');
}

function referencesName(value: unknown): boolean {
  return JSON.stringify(value ?? null).includes('"name');
}

/** `name`, but blank on minor streets below MINOR_STREET_NAME_MIN_ZOOM (a blank label is not drawn). */
function streetNameExpression(name: ExpressionSpecification): ExpressionSpecification {
  const isMinor: ExpressionSpecification = ['match', ['get', 'class'], MINOR_STREET_CLASSES, true, false];
  return ['step', ['zoom'], ['case', isMinor, '', name], MINOR_STREET_NAME_MIN_ZOOM, name];
}

function tuneLayer(layer: LayerSpecification, p: WebMapPalette, options: WebStyleOptions): LayerSpecification {
  if (HIDDEN_LAYER_TYPES.has(layer.type)) return hide(layer);
  const id = layer.id;
  const sourceLayer = sourceLayerOf(layer);

  switch (layer.type) {
    case 'background':
      return { ...layer, paint: { ...layer.paint, 'background-color': p.land } };

    case 'fill': {
      const color = areaColor(id, sourceLayer, p);
      if (color === null) return layer;
      const paint = { ...layer.paint, 'fill-color': color };
      if (/wetland/.test(id) === false) delete paint['fill-pattern'];
      if (sourceLayer === 'building') paint['fill-outline-color'] = p.buildingOutline;
      else delete paint['fill-outline-color'];
      return { ...layer, paint };
    }

    case 'line': {
      if (sourceLayer === 'transportation') return { ...layer, paint: { ...layer.paint, 'line-color': roadColor(id, p) } };
      if (sourceLayer === 'waterway') return { ...layer, paint: { ...layer.paint, 'line-color': p.waterway } };
      if (sourceLayer === 'boundary') return { ...layer, paint: { ...layer.paint, 'line-color': p.boundary } };
      if (sourceLayer === 'aeroway') return { ...layer, paint: { ...layer.paint, 'line-color': p.runway } };
      if (sourceLayer === 'park') return hide(layer);
      return layer;
    }

    case 'symbol': {
      if (sourceLayer === 'poi' && (layer.minzoom ?? 0) >= MINOR_POI_MIN_ZOOM) return hide(layer);
      const layout = { ...layer.layout };
      const textField = layout['text-field'];
      const isName = referencesName(textField);
      // Road numbers belong in their shields; "dark" also prints them as bare text, which only adds noise.
      if (sourceLayer === 'transportation_name' && textField !== undefined && !isName && layout['icon-image'] === undefined) {
        return hide(layer);
      }
      // Names are written as they are spelled, like everywhere else in the app: no capitals-only or
      // letter-spaced labels ("dark" capitalises every place and street name).
      delete layout['text-transform'];
      if (isName) {
        delete layout['text-letter-spacing'];
        const name = localizedNameExpression(options.language);
        const startsLate = (layer.minzoom ?? 0) >= MINOR_STREET_NAME_MIN_ZOOM;
        layout['text-field'] = sourceLayer === 'transportation_name' && !startsLate ? streetNameExpression(name) : name;
        // Sizes that follow the zoom are the style's own design; fixed ones only get a readable floor.
        const size = layout['text-size'];
        if (typeof size === 'number' && size < MIN_NAME_TEXT_SIZE) layout['text-size'] = MIN_NAME_TEXT_SIZE;
      }
      const font = layout['text-font'];
      if (RTL_LANGUAGES_SET.has(options.language) && isFontList(font)) {
        layout['text-font'] = font.map((f) => f.replace(ITALIC_FONT, 'Regular'));
      }
      const paint = { ...layer.paint };
      if (sourceLayer === 'place') {
        const major = /city|capital|country|state|town/.test(id);
        paint['text-color'] = major ? p.placeLabel : p.placeLabelMinor;
        paint['text-halo-color'] = p.labelHalo;
        paint['text-halo-width'] = 1.4;
      } else if (sourceLayer === 'transportation_name') {
        if (layout['icon-image'] === undefined) {
          paint['text-color'] = p.roadLabel;
          paint['text-halo-color'] = p.roadLabelHalo;
          paint['text-halo-width'] = 1.2;
        }
      } else if (sourceLayer === 'water_name' || sourceLayer === 'waterway') {
        paint['text-color'] = p.waterLabel;
        paint['text-halo-color'] = p.labelHalo;
        paint['text-halo-width'] = 1.2;
      } else if (sourceLayer === 'poi' || sourceLayer === 'aerodrome_label') {
        paint['text-color'] = p.poiLabel;
        paint['text-halo-color'] = p.labelHalo;
        paint['text-halo-width'] = 1;
        paint['icon-opacity'] = p.poiIconOpacity;
      } else if (sourceLayer === 'transportation') {
        paint['icon-opacity'] = 0.45;
      }
      return { ...layer, layout, paint };
    }

    default:
      return layer;
  }
}

function resolveSourceUrls(source: SourceSpecification, base: string): SourceSpecification {
  switch (source.type) {
    case 'vector':
    case 'raster':
    case 'raster-dem':
      return {
        ...source,
        ...(source.url === undefined ? {} : { url: resolveStyleUrl(source.url, base) }),
        ...(source.tiles === undefined ? {} : { tiles: source.tiles.map((tile) => resolveStyleUrl(tile, base)) }),
      };
    default:
      return source;
  }
}

function resolveSprite(sprite: StyleSpecification['sprite'], base: string): StyleSpecification['sprite'] {
  if (sprite === undefined) return sprite;
  if (typeof sprite === 'string') return resolveStyleUrl(sprite, base);
  return sprite.map((entry) => ({ ...entry, url: resolveStyleUrl(entry.url, base) }));
}

function tuneSource(source: SourceSpecification): SourceSpecification {
  if (source.type !== 'vector') return source;
  const url = source.url ?? source.tiles?.[0] ?? '';
  return url.includes(OPENFREEMAP_HOST) ? { ...source, attribution: ATTRIBUTION_HTML } : source;
}

function overlaySlot(): LayerSpecification {
  return { id: OVERLAY_SLOT_ID, type: 'background', layout: { visibility: 'none' } };
}

/** Text labels (names, road numbers). Icon-only symbols such as one-way arrows belong to the road below them. */
function isLabel(layer: LayerSpecification): boolean {
  return layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined;
}

function isAppLayer(layer: LayerSpecification): boolean {
  return layer.id === OVERLAY_SLOT_ID || layer.id.startsWith(OVERLAY_PREFIX);
}

/**
 * Retunes an OpenMapTiles-schema style (OpenFreeMap "liberty" / "dark") for Axiaway. Unknown layers are
 * left alone, so another provider's style still works. Every label moves above every road, bridge and
 * building (the "dark" style draws water names under the roads), with the overlay slot in between. When
 * `previous` is given (theme or language switch), the app's own overlay sources and layers (`wm-…`) are
 * carried over into the slot.
 */
export function tuneWebMapStyle(next: StyleSpecification, options: WebStyleOptions, previous?: StyleSpecification): StyleSpecification {
  const p = webMapPalettes[options.scheme];
  const base = options.baseUrl;
  const sources: StyleSpecification['sources'] = {};
  for (const [id, source] of Object.entries(next.sources)) sources[id] = tuneSource(base ? resolveSourceUrls(source, base) : source);
  const tuned = next.layers.filter((layer) => !isAppLayer(layer)).map((layer) => tuneLayer(layer, p, options));

  const overlays = previous ? previous.layers.filter((layer) => layer.id.startsWith(OVERLAY_PREFIX)) : [];
  if (previous) {
    for (const [id, source] of Object.entries(previous.sources)) {
      if (id.startsWith(OVERLAY_PREFIX)) sources[id] = source;
    }
  }

  const layers = [...tuned.filter((layer) => !isLabel(layer)), ...overlays, overlaySlot(), ...tuned.filter(isLabel)];
  const urls = base
    ? {
        ...(next.glyphs === undefined ? {} : { glyphs: resolveStyleUrl(next.glyphs, base) }),
        ...(next.sprite === undefined ? {} : { sprite: resolveSprite(next.sprite, base) }),
      }
    : {};
  return { ...next, ...urls, sources, layers };
}
