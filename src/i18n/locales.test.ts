/**
 * Translation parity: every key exists in en, ar and ckb with a non-empty value and the same
 * {{placeholders}}, and Kurdish text never uses the Arabic letters ك (U+0643) or ي (U+064A).
 */
import { NAMESPACES, resources } from './index';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

const LANGUAGES = ['en', 'ar', 'ckb'] as const;
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*(?:,[^}]*)?\}\}/g;

/** Flattens nested JSON into "a.b.c" → value. */
function flatten(value: Json, prefix = '', out: Record<string, Json> = {}): Record<string, Json> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) flatten(child, prefix ? `${prefix}.${key}` : key, out);
  } else {
    out[prefix] = value;
  }
  return out;
}

function baseKey(key: string): string {
  return key.replace(PLURAL_SUFFIX, '');
}

/** Placeholders per base key (union over plural variants). */
function placeholdersByBaseKey(flat: Record<string, Json>): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  for (const [key, value] of Object.entries(flat)) {
    const set = (out[baseKey(key)] ??= new Set());
    if (typeof value === 'string') for (const m of value.matchAll(PLACEHOLDER)) set.add(m[1]);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v].sort()]));
}

function flatFor(lang: (typeof LANGUAGES)[number], ns: (typeof NAMESPACES)[number]): Record<string, Json> {
  return flatten(resources[lang][ns] as Json);
}

describe.each(NAMESPACES)('namespace "%s"', (ns) => {
  const flat = Object.fromEntries(LANGUAGES.map((lang) => [lang, flatFor(lang, ns)])) as Record<
    (typeof LANGUAGES)[number],
    Record<string, Json>
  >;

  it('has the same keys in en, ar and ckb (plural suffixes ignored)', () => {
    const keys = (lang: (typeof LANGUAGES)[number]) => [...new Set(Object.keys(flat[lang]).map(baseKey))].sort();
    expect(keys('ar')).toEqual(keys('en'));
    expect(keys('ckb')).toEqual(keys('en'));
  });

  it('has no empty values', () => {
    for (const lang of LANGUAGES) {
      const empty = Object.entries(flat[lang])
        .filter(([, v]) => typeof v !== 'string' || v.trim() === '')
        .map(([k]) => `${lang}:${ns}:${k}`);
      expect(empty).toEqual([]);
    }
  });

  it('uses the same {{placeholders}} for every key', () => {
    const en = placeholdersByBaseKey(flat.en);
    for (const lang of ['ar', 'ckb'] as const) {
      const other = placeholdersByBaseKey(flat[lang]);
      for (const key of Object.keys(en)) {
        expect({ key: `${lang}:${ns}:${key}`, placeholders: other[key] }).toEqual({
          key: `${lang}:${ns}:${key}`,
          placeholders: en[key],
        });
      }
    }
  });

  it('writes Kurdish with Kurdish letters (no ك U+0643, no ي U+064A)', () => {
    const offenders = Object.entries(flat.ckb)
      .filter(([, v]) => typeof v === 'string' && /[كي]/.test(v))
      .map(([k, v]) => `ckb:${ns}:${k} = ${String(v)}`);
    expect(offenders).toEqual([]);
  });
});
