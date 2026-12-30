import { formatPhoneInput, isValidPhoneInput, toE164 } from './phone-format';

describe('formatPhoneInput', () => {
  it('formats Arabic-Indic digits in the national style', () => {
    expect(formatPhoneInput('٠٧٧٠١٢٣٤٥٦٧')).toBe('0770 123 4567');
  });
  it('formats Extended Arabic-Indic digits', () => {
    expect(formatPhoneInput('۰۷۷۰۱۲۳۴۵۶۷')).toBe('0770 123 4567');
  });
  it('formats as you type, with and without the leading 0', () => {
    expect(formatPhoneInput('0')).toBe('0');
    expect(formatPhoneInput('07701')).toBe('0770 1');
    expect(formatPhoneInput('0770123')).toBe('0770 123');
    expect(formatPhoneInput('770123')).toBe('770 123');
    expect(formatPhoneInput('7701234567')).toBe('770 123 4567');
  });
  it('drops a pasted country code', () => {
    expect(formatPhoneInput('+964 770 123 4567')).toBe('770 123 4567');
    expect(formatPhoneInput('00964-770-123-4567')).toBe('770 123 4567');
    expect(formatPhoneInput('+964 (0) 770 123 4567')).toBe('0770 123 4567');
    expect(formatPhoneInput('9647701234567')).toBe('770 123 4567');
  });
  it('caps the length and ignores letters', () => {
    expect(formatPhoneInput('0770 123 4567 89')).toBe('0770 123 4567');
    expect(formatPhoneInput('07a70')).toBe('0770');
    expect(formatPhoneInput('')).toBe('');
  });
});

describe('toE164 / isValidPhoneInput', () => {
  it('normalises', () => {
    expect(toE164('770 123 4567')).toBe('+9647701234567');
    expect(toE164('0770 123 4567')).toBe('+9647701234567');
    expect(toE164('٠٧٧٠ ١٢٣ ٤٥٦٧')).toBe('+9647701234567');
  });
  it('rejects short and non-mobile numbers', () => {
    expect(toE164('0770 123')).toBeNull();
    expect(toE164('0170 123 4567')).toBeNull();
    expect(isValidPhoneInput('0770 123 4567')).toBe(true);
    expect(isValidPhoneInput('0770 123')).toBe(false);
  });
});
