/**
 * Plural rules for the phone app.
 *
 * i18next picks the text for a count ("1 seat", "3 seats") with Intl.PluralRules. Browsers have it; Hermes,
 * the JavaScript engine inside the iPhone and Android app, does not. Without it i18next only tells 1 from
 * everything else, and Arabic counts from 2 to 99 get the wrong word. This file supplies the rules
 * (Unicode CLDR) for the app's three languages, only where the engine has none of its own.
 *
 * Imported by ./index before i18next starts. A new language needs its rule here.
 */
type PluralForm = Intl.LDMLPluralRule;

function arabicForm(n: number): PluralForm {
  if (n === 0) return 'zero';
  if (n === 1) return 'one';
  if (n === 2) return 'two';
  const lastTwo = n % 100;
  if (Number.isInteger(n) && lastTwo >= 3 && lastTwo <= 10) return 'few';
  if (Number.isInteger(n) && lastTwo >= 11) return 'many';
  return 'other';
}

/** English and Kurdish (Sorani): one thing, or any other number. */
function oneOrOther(n: number): PluralForm {
  return n === 1 ? 'one' : 'other';
}

/** The part of Intl.PluralRules that i18next uses. */
export class AppPluralRules {
  private readonly arabic: boolean;

  constructor(locales?: string | readonly string[]) {
    const locale = typeof locales === 'string' ? locales : locales?.[0];
    this.arabic = locale?.split('-')[0] === 'ar';
  }

  select(n: number): PluralForm {
    return this.arabic ? arabicForm(n) : oneOrOther(n);
  }

  resolvedOptions(): { pluralCategories: PluralForm[] } {
    return { pluralCategories: this.arabic ? ['zero', 'one', 'two', 'few', 'many', 'other'] : ['one', 'other'] };
  }
}

export function installPluralRules(intl: { PluralRules?: unknown }): void {
  if (!intl.PluralRules) intl.PluralRules = AppPluralRules;
}

installPluralRules(Intl);
