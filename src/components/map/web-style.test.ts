import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

import {
  OVERLAY_PREFIX,
  OVERLAY_SLOT_ID,
  localizedNameExpression,
  resolveStyleUrl,
  tuneWebMapStyle,
  webMapPalettes,
} from './web-style';

const NAME_FIELD: ExpressionSpecification = [
  'case',
  ['has', 'name:nonlatin'],
  ['concat', ['get', 'name:latin'], '\n', ['get', 'name:nonlatin']],
  ['coalesce', ['get', 'name_en'], ['get', 'name']],
];

/** A miniature OpenFreeMap-like style (layer ids and source layers of "liberty", plus "dark"'s low water name). */
function fixture(): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      ne2_shaded: { type: 'raster', tiles: ['https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png'], tileSize: 256 },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
      { id: 'natural_earth', type: 'raster', source: 'ne2_shaded' },
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': 'rgb(158,189,255)' } },
      { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': '#d8e8c8' } },
      {
        id: 'water_name',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'water_name',
        layout: { 'text-field': NAME_FIELD, 'text-font': ['Noto Sans Italic'], 'text-letter-spacing': 0.2 },
      },
      { id: 'road_motorway_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#e9ac77' } },
      { id: 'road_motorway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#fc8', 'line-width': 4 } },
      { id: 'road_minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#fff' } },
      {
        id: 'road_one_way_arrow',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 16,
        layout: { 'icon-image': 'arrow' },
      },
      { id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', paint: { 'fill-extrusion-color': '#ccc' } },
      {
        id: 'poi_r20',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 17,
        layout: { 'text-field': NAME_FIELD, 'text-font': ['Noto Sans Italic'] },
      },
      {
        id: 'poi_r1',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 15,
        layout: { 'text-field': NAME_FIELD, 'text-font': ['Noto Sans Italic'] },
      },
      {
        id: 'highway-shield-non-us',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        layout: { 'text-field': ['to-string', ['get', 'ref']], 'text-font': ['Noto Sans Regular'], 'icon-image': ['concat', 'road_', ['get', 'ref_length']] },
      },
      {
        // "dark" prints motorway numbers as bare text, without a shield.
        id: 'highway_name_motorway',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        layout: { 'text-field': ['to-string', ['get', 'ref']], 'text-font': ['Noto Sans Regular'] },
      },
      {
        id: 'highway_name_other',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        layout: { 'text-field': NAME_FIELD, 'text-font': ['Noto Sans Regular'], 'text-transform': 'uppercase', 'text-size': 10 },
      },
      {
        id: 'label_city',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        layout: { 'text-field': NAME_FIELD, 'text-font': ['Noto Sans Regular'], 'text-transform': 'uppercase', 'text-letter-spacing': 0.1 },
        paint: { 'text-color': '#000' },
      },
    ],
  };
}

function layer(style: StyleSpecification, id: string): LayerSpecification {
  const found = style.layers.find((l) => l.id === id);
  if (!found) throw new Error(`missing layer ${id}`);
  return found;
}

function paintOf(l: LayerSpecification): Record<string, unknown> {
  return ('paint' in l && l.paint ? l.paint : {}) as Record<string, unknown>;
}

function layoutOf(l: LayerSpecification): Record<string, unknown> {
  return ('layout' in l && l.layout ? l.layout : {}) as Record<string, unknown>;
}

describe('tuneWebMapStyle', () => {
  it('paints land, water and parks with the Axiaway palette', () => {
    const light = tuneWebMapStyle(fixture(), { scheme: 'light', language: 'en' });
    expect(paintOf(layer(light, 'background'))['background-color']).toBe(webMapPalettes.light.land);
    expect(paintOf(layer(light, 'water'))['fill-color']).toBe(webMapPalettes.light.water);
    expect(paintOf(layer(light, 'park'))['fill-color']).toBe(webMapPalettes.light.park);

    const dark = tuneWebMapStyle(fixture(), { scheme: 'dark', language: 'en' });
    expect(paintOf(layer(dark, 'background'))['background-color']).toBe(webMapPalettes.dark.land);
    expect(paintOf(layer(dark, 'water'))['fill-color']).toBe(webMapPalettes.dark.water);
  });

  it('colours roads by class, casing included', () => {
    const style = tuneWebMapStyle(fixture(), { scheme: 'light', language: 'en' });
    const p = webMapPalettes.light;
    expect(paintOf(layer(style, 'road_motorway'))['line-color']).toBe(p.roadMotorway);
    expect(paintOf(layer(style, 'road_motorway'))['line-width']).toBe(4);
    expect(paintOf(layer(style, 'road_motorway_casing'))['line-color']).toBe(p.roadMotorwayCasing);
    expect(paintOf(layer(style, 'road_minor'))['line-color']).toBe(p.roadMinor);
  });

  it('hides the relief raster, 3D buildings and minor POIs, and mutes the rest', () => {
    const style = tuneWebMapStyle(fixture(), { scheme: 'light', language: 'en' });
    expect(layoutOf(layer(style, 'natural_earth')).visibility).toBe('none');
    expect(layoutOf(layer(style, 'building-3d')).visibility).toBe('none');
    expect(layoutOf(layer(style, 'poi_r20')).visibility).toBe('none');
    expect(layoutOf(layer(style, 'poi_r1')).visibility).not.toBe('none');
    expect(paintOf(layer(style, 'poi_r1'))['text-color']).toBe(webMapPalettes.light.poiLabel);
  });

  it('shows place names in the app language and keeps road numbers in their shields', () => {
    const style = tuneWebMapStyle(fixture(), { scheme: 'light', language: 'ar' });
    expect(layoutOf(layer(style, 'label_city'))['text-field']).toEqual(localizedNameExpression('ar'));
    const shield = layoutOf(layer(style, 'highway-shield-non-us'));
    expect(shield['text-field']).toEqual(['to-string', ['get', 'ref']]);
    expect(shield.visibility).not.toBe('none');
    // Arabic script has no italics: use the regular face so every glyph exists.
    expect(layoutOf(layer(style, 'poi_r1'))['text-font']).toEqual(['Noto Sans Regular']);
  });

  it('hides road numbers printed without a shield', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const style = tuneWebMapStyle(fixture(), { scheme, language: 'en' });
      expect(layoutOf(layer(style, 'highway_name_motorway')).visibility).toBe('none');
    }
  });

  it('names minor streets only from zoom 15, like the light style', () => {
    const name = localizedNameExpression('ar');
    const style = tuneWebMapStyle(fixture(), { scheme: 'dark', language: 'ar' });
    expect(layoutOf(layer(style, 'highway_name_other'))['text-field']).toEqual([
      'step',
      ['zoom'],
      ['case', ['match', ['get', 'class'], ['minor', 'service', 'track', 'path'], true, false], '', name],
      15,
      name,
    ]);
  });

  it('keeps names at least 12 px, and sizes that follow the zoom as they are', () => {
    const input = fixture();
    const city = input.layers.find((l) => l.id === 'label_city');
    const zoomed = ['interpolate', ['linear'], ['zoom'], 4, 11, 11, 18];
    if (city?.type === 'symbol') city.layout = { ...city.layout, 'text-size': zoomed as ExpressionSpecification };
    const style = tuneWebMapStyle(input, { scheme: 'dark', language: 'en' });
    expect(layoutOf(layer(style, 'highway_name_other'))['text-size']).toBe(12);
    expect(layoutOf(layer(style, 'label_city'))['text-size']).toEqual(zoomed);
  });

  it('writes names as they are spelled: no capitals-only or letter-spaced labels', () => {
    const style = tuneWebMapStyle(fixture(), { scheme: 'dark', language: 'en' });
    for (const id of ['label_city', 'highway_name_other', 'water_name']) {
      const labelLayout = layoutOf(layer(style, id));
      expect(labelLayout['text-transform'] ?? 'none').toBe('none');
      expect(labelLayout['text-letter-spacing']).toBeUndefined();
      expect(labelLayout.visibility).not.toBe('none');
    }
  });

  it('prefers the Arabic, Kurdish or English name with sensible fallbacks', () => {
    expect(localizedNameExpression('ar')).toEqual(['coalesce', ['get', 'name:ar'], ['get', 'name'], ['get', 'name:latin']]);
    expect(localizedNameExpression('ckb')[1]).toEqual(['get', 'name:ckb']);
    expect(localizedNameExpression('en')[1]).toEqual(['get', 'name:en']);
  });

  it('credits OpenStreetMap on the vector source', () => {
    const style = tuneWebMapStyle(fixture(), { scheme: 'light', language: 'en' });
    const source = style.sources.openmaptiles;
    expect(source.type).toBe('vector');
    expect('attribution' in source ? source.attribution : '').toContain('© OpenStreetMap contributors');
  });

  it('lifts every label above roads and buildings, with the overlay slot in between', () => {
    const style = tuneWebMapStyle(fixture(), { scheme: 'dark', language: 'en' });
    const ids = style.layers.map((l) => l.id);
    const slot = ids.indexOf(OVERLAY_SLOT_ID);
    expect(layoutOf(layer(style, OVERLAY_SLOT_ID)).visibility).toBe('none');
    // Geometry and icon-only symbols (one-way arrows) stay below the slot, in their original order...
    expect(ids.slice(0, slot)).toEqual([
      'background',
      'natural_earth',
      'water',
      'park',
      'road_motorway_casing',
      'road_motorway',
      'road_minor',
      'road_one_way_arrow',
      'building-3d',
    ]);
    // ...and every label sits above it, in its original order (the water name was under the roads).
    expect(ids.slice(slot + 1)).toEqual([
      'water_name',
      'poi_r20',
      'poi_r1',
      'highway-shield-non-us',
      'highway_name_motorway',
      'highway_name_other',
      'label_city',
    ]);
  });

  it('carries the app overlays over from the previous style into the slot', () => {
    const previous = tuneWebMapStyle(fixture(), { scheme: 'light', language: 'en' });
    const route = `${OVERLAY_PREFIX}line-route`;
    previous.sources[route] = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
    previous.layers.splice(
      previous.layers.findIndex((l) => l.id === OVERLAY_SLOT_ID),
      0,
      { id: `${route}-casing`, type: 'line', source: route },
      { id: route, type: 'line', source: route },
    );
    const style = tuneWebMapStyle(fixture(), { scheme: 'dark', language: 'en' }, previous);
    expect(style.sources[route]).toBeDefined();
    const ids = style.layers.map((l) => l.id);
    expect(ids.filter((id) => id === OVERLAY_SLOT_ID)).toHaveLength(1);
    const slot = ids.indexOf(OVERLAY_SLOT_ID);
    expect(ids.slice(slot - 2, slot)).toEqual([`${route}-casing`, route]);
    expect(ids.indexOf('road_minor')).toBeLessThan(slot - 2);
  });

  it('does not mutate its input', () => {
    const input = fixture();
    const snapshot = JSON.stringify(input);
    tuneWebMapStyle(input, { scheme: 'dark', language: 'ckb' });
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});

describe('styles shipped next to the web build', () => {
  const base = 'https://example.org/app/map/liberty.json';

  it('resolves relative URLs against the style and keeps MapLibre placeholders', () => {
    expect(resolveStyleUrl('tiles/{z}/{x}/{y}.pbf', base)).toBe('https://example.org/app/map/tiles/{z}/{x}/{y}.pbf');
    expect(resolveStyleUrl('fonts/{fontstack}/{range}.pbf', base)).toBe('https://example.org/app/map/fonts/{fontstack}/{range}.pbf');
    expect(resolveStyleUrl('{z}.pbf', base)).toBe('https://example.org/app/map/{z}.pbf');
    expect(resolveStyleUrl('../sprites/ofm', base)).toBe('https://example.org/app/sprites/ofm');
    expect(resolveStyleUrl('https://tiles.openfreemap.org/planet', base)).toBe('https://tiles.openfreemap.org/planet');
  });

  it('makes glyph, sprite and tile URLs absolute when the style URL is known', () => {
    const style: StyleSpecification = {
      version: 8,
      glyphs: 'fonts/{fontstack}/{range}.pbf',
      sprite: [{ id: 'default', url: 'sprites/ofm' }],
      sources: {
        openmaptiles: { type: 'vector', tiles: ['tiles/{z}/{x}/{y}.pbf'], maxzoom: 14 },
        hosted: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      },
      layers: [],
    };
    const tuned = tuneWebMapStyle(style, { scheme: 'light', language: 'en', baseUrl: base });
    expect(tuned.glyphs).toBe('https://example.org/app/map/fonts/{fontstack}/{range}.pbf');
    expect(tuned.sprite).toEqual([{ id: 'default', url: 'https://example.org/app/map/sprites/ofm' }]);
    expect(tuned.sources.openmaptiles).toMatchObject({ tiles: ['https://example.org/app/map/tiles/{z}/{x}/{y}.pbf'], maxzoom: 14 });
    expect(tuned.sources.hosted).toMatchObject({ url: 'https://tiles.openfreemap.org/planet' });

    const untouched = tuneWebMapStyle({ ...style, sprite: 'sprites/ofm' }, { scheme: 'light', language: 'en' });
    expect(untouched.sprite).toBe('sprites/ofm');
    expect(untouched.sources.openmaptiles).toMatchObject({ tiles: ['tiles/{z}/{x}/{y}.pbf'] });
  });
});
