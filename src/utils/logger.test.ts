import { logger, redact, setLogSink } from './logger';

describe('logger', () => {
  const lines: string[] = [];
  beforeEach(() => {
    lines.length = 0;
    setLogSink((level, message, data) => lines.push(`${level} ${message} ${data === undefined ? '' : JSON.stringify(data)}`));
  });
  afterAll(() => setLogSink(null));

  it('never prints phone numbers, tokens or codes', () => {
    const token = 'wm_3f9a1c0b7d2e4f6a8b9c0d1e2f3a4b5c6d7e8f9a';
    logger.info('sign in +9647701234567 with code 482913', { phone: '+9647701234567', token, nested: { accessToken: token, note: `Bearer ${token}` } });
    logger.warn(`request failed for 0770 123 4567 (${token})`);
    logger.error('oops', new Error(`bad token ${token} for +964 770 123 4567`));
    const out = lines.join('\n');
    expect(out).not.toContain('+9647701234567');
    expect(out).not.toContain('0770 123 4567');
    expect(out).not.toContain('770 123 4567');
    expect(out).not.toContain(token);
    expect(out).not.toContain('482913');
    expect(lines).toHaveLength(3);
  });

  it('rounds coordinates to 2 decimals', () => {
    logger.debug('fix at 33.312345,44.361234', { location: { latitude: 33.312345, longitude: 44.361234 }, lat: 36.19123 });
    expect(lines[0]).toContain('33.31,44.36');
    expect(lines[0]).toContain('"latitude":33.31');
    expect(lines[0]).toContain('"longitude":44.36');
    expect(lines[0]).toContain('"lat":36.19');
    expect(lines[0]).not.toContain('33.312345');
  });

  it('redacts Arabic-Indic phone digits and survives cycles', () => {
    const data: { self?: unknown; phone: string } = { phone: '٠٧٧٠١٢٣٤٥٦٧' };
    data.self = data;
    const safe = JSON.stringify(redact(data));
    expect(safe).not.toContain('٠٧٧٠١٢٣٤٥٦٧');
    expect(safe).toContain('[circular]');
    expect(redact('call ٠٧٧٠١٢٣٤٥٦٧ now')).toBe('call [phone] now');
  });
});
