import { normalizeDigits, onlyDigits, parseIntLoose, toArabicIndicDigits } from './digits';

describe('digits', () => {
  it('normalises Arabic-Indic and Extended Arabic-Indic digits', () => {
    expect(normalizeDigits('٠٧٧٠١٢٣٤٥٦٧')).toBe('07701234567');
    expect(normalizeDigits('۰۷۵۰ ۱۲۳ ۴۵۶۷')).toBe('0750 123 4567');
    expect(normalizeDigits('+964 ٧٧٠')).toBe('+964 770');
  });

  it('keeps only digits', () => {
    expect(onlyDigits('+964 (770) 123-45-67')).toBe('9647701234567');
    expect(onlyDigits('١٢٣abc۴۵۶')).toBe('123456');
  });

  it('converts to Arabic-Indic digits for display', () => {
    expect(toArabicIndicDigits('07:30 · 3,000')).toBe('٠٧:٣٠ · ٣,٠٠٠');
  });

  it('parses loose integers', () => {
    expect(parseIntLoose('٣')).toBe(3);
    expect(parseIntLoose('۵,۰۰۰')).toBe(5000);
    expect(parseIntLoose('abc')).toBeNull();
  });
});
