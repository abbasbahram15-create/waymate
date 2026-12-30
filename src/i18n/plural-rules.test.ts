import { AppPluralRules, installPluralRules } from './plural-rules';

const LANGUAGES = ['en', 'ar', 'ckb'] as const;

describe('AppPluralRules', () => {
  it.each(LANGUAGES)('agrees with the standard rules in %s', (language) => {
    const standard = new Intl.PluralRules(language);
    const ours = new AppPluralRules(language);
    for (let n = 0; n <= 1250; n += 1) expect(`${n}: ${ours.select(n)}`).toBe(`${n}: ${standard.select(n)}`);
    for (const n of [0.5, 1.5, 2.5, 10_003, 1_000_000]) expect(`${n}: ${ours.select(n)}`).toBe(`${n}: ${standard.select(n)}`);
    expect([...ours.resolvedOptions().pluralCategories].sort()).toEqual([...standard.resolvedOptions().pluralCategories].sort());
  });

  it('reads the language from a longer code or a list', () => {
    expect(new AppPluralRules('ar-IQ').select(3)).toBe('few');
    expect(new AppPluralRules(['ar', 'en']).select(2)).toBe('two');
    expect(new AppPluralRules().select(2)).toBe('other');
  });
});

describe('installPluralRules', () => {
  it('fills the gap only when the engine has no rules of its own', () => {
    const phone: { PluralRules?: unknown } = {};
    installPluralRules(phone);
    expect(phone.PluralRules).toBe(AppPluralRules);

    const own = class {};
    const browser: { PluralRules?: unknown } = { PluralRules: own };
    installPluralRules(browser);
    expect(browser.PluralRules).toBe(own);
  });
});

describe('texts with a count on an engine without Intl.PluralRules (the phone app)', () => {
  const standard = Object.getOwnPropertyDescriptor(Intl, 'PluralRules');

  afterEach(() => {
    if (standard) Object.defineProperty(Intl, 'PluralRules', standard);
    jest.resetModules();
  });

  it('gives Arabic the right word for every count', () => {
    Reflect.deleteProperty(Intl, 'PluralRules');
    jest.resetModules();
    const { i18n } = jest.requireActual<typeof import('./index')>('./index');
    const seats = (count: number) => i18n.t('rides:card.seatsLeft', { lng: 'ar', count, n: String(count) });
    const forms = i18n.getResourceBundle('ar', 'rides').card as Record<string, string>;
    const text = (form: string, count: number) => forms[`seatsLeft_${form}`].replace('{{n}}', String(count));

    expect(seats(1)).toBe(text('one', 1));
    expect(seats(2)).toBe(text('two', 2));
    expect(seats(3)).toBe(text('few', 3));
    expect(seats(11)).toBe(text('many', 11));
    expect(seats(100)).toBe(text('other', 100));
    expect(new Set(['two', 'few', 'many'].map((form) => forms[`seatsLeft_${form}`])).size).toBe(3);
  });
});
