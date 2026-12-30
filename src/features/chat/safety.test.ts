import { detectCardNumber, linkHost, openableUrl, splitLinks } from './safety';

describe('detectCardNumber', () => {
  it('finds a card number with spaces, dashes and Arabic-Indic digits', () => {
    expect(detectCardNumber('4111 1111 1111 1111')).toBe(true);
    expect(detectCardNumber('4111-1111-1111-1111')).toBe(true);
    expect(detectCardNumber('٤١١١ ١١١١ ١١١١ ١١١١')).toBe(true);
    expect(detectCardNumber('my card is 4111111111111111 ok')).toBe(true);
    expect(detectCardNumber('۴۱۱۱۱۱۱۱۱۱۱۱۱۱۱۱')).toBe(true);
  });

  it('ignores phone numbers, short numbers and numbers that fail Luhn', () => {
    expect(detectCardNumber('0770 123 4567')).toBe(false);
    expect(detectCardNumber('+964 770 123 4567')).toBe(false);
    expect(detectCardNumber('4111 1111 1111 1112')).toBe(false);
    expect(detectCardNumber('I leave at 7:30, 3000 per seat')).toBe(false);
    expect(detectCardNumber('')).toBe(false);
  });
});

describe('splitLinks', () => {
  it('splits text around a link', () => {
    expect(splitLinks('see https://x.iq now')).toEqual([
      { type: 'text', value: 'see ' },
      { type: 'link', value: 'https://x.iq' },
      { type: 'text', value: ' now' },
    ]);
  });

  it('keeps sentence punctuation out of the link', () => {
    expect(splitLinks('go to www.example.com/a?b=1.')).toEqual([
      { type: 'text', value: 'go to ' },
      { type: 'link', value: 'www.example.com/a?b=1' },
      { type: 'text', value: '.' },
    ]);
  });

  it('returns plain text unchanged', () => {
    expect(splitLinks('no links here')).toEqual([{ type: 'text', value: 'no links here' }]);
    expect(splitLinks('')).toEqual([{ type: 'text', value: '' }]);
  });
});

describe('openableUrl', () => {
  it('opens only http(s)', () => {
    expect(openableUrl('https://x.iq')).toBe('https://x.iq/');
    expect(openableUrl('www.x.iq/a')).toBe('https://www.x.iq/a');
    expect(openableUrl('javascript:alert(1)')).toBeNull();
    expect(linkHost('https://www.x.iq/a')).toBe('x.iq');
  });
});
