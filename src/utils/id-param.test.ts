import { idParam } from './id-param';

describe('idParam', () => {
  it('accepts ids and takes the first of a repeated key', () => {
    expect(idParam('th-trip-ahmed-1-am')).toBe('th-trip-ahmed-1-am');
    expect(idParam('bk_m4x2k9a1q7c3f0')).toBe('bk_m4x2k9a1q7c3f0');
    expect(idParam(['drv-ahmed', 'x'])).toBe('drv-ahmed');
  });
  it('rejects missing, empty, overlong and odd values', () => {
    expect(idParam(undefined)).toBeNull();
    expect(idParam('')).toBeNull();
    expect(idParam([])).toBeNull();
    expect(idParam('a'.repeat(65))).toBeNull();
    expect(idParam('../x')).toBeNull();
    expect(idParam('a b')).toBeNull();
  });
});
