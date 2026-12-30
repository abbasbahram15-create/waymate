import { newId, newToken, randomDigits } from './id';

describe('ids', () => {
  it('creates unique prefixed ids', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newId('bk')));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(id).toMatch(/^bk_[a-z0-9]{12,}$/);
  });

  it('creates opaque tokens and numeric codes', () => {
    expect(newToken()).toMatch(/^wm_[0-9a-f]{64}$/);
    expect(newToken()).not.toBe(newToken());
    for (let i = 0; i < 50; i++) expect(randomDigits(6)).toMatch(/^\d{6}$/);
  });
});
