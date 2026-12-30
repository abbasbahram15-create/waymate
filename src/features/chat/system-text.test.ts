import { createFormat } from '@/i18n/format';
import { i18n } from '@/i18n';

import { SYSTEM_KEYS, systemText } from './system-text';

const f = createFormat('en', 'auto');

describe('systemText', () => {
  const t = i18n.getFixedT('en', 'chat');

  it('resolves system.bookingConfirmed with the name', () => {
    expect(systemText({ systemKey: 'system.bookingConfirmed', systemParams: { name: 'Ahmed' } }, t, f)).toBe('Ahmed confirmed the booking.');
  });

  it('formats seats, price and optional reasons', () => {
    expect(systemText({ systemKey: 'system.bookingRequested', systemParams: { name: 'Sara', seats: 2 } }, t, f)).toBe('Sara asked for 2 seats.');
    expect(systemText({ systemKey: 'system.bookingRequested', systemParams: { name: 'Sara', seats: 1 } }, t, f)).toBe('Sara asked for 1 seat.');
    expect(systemText({ systemKey: 'system.priceAgreed', systemParams: { amount: 3000, per: 'seat', currency: 'IQD' } }, t, f)).toContain('3,000 IQD per seat');
    expect(systemText({ systemKey: 'system.tripCancelled' }, t, f)).toBe('The trip was cancelled.');
    expect(systemText({ systemKey: 'system.tripCancelled', systemParams: { reason: 'car problem' } }, t, f)).toBe('The trip was cancelled: car problem');
  });

  it('falls back for unknown keys and missing names', () => {
    expect(systemText({ systemKey: 'system.nope' }, t, f)).toBe('Update');
    expect(systemText({ systemKey: 'system.riderJoined' }, t, f)).toBe('Someone joined the trip.');
  });

  it('defines every key in all three languages', () => {
    for (const lng of ['en', 'ar', 'ckb'] as const) {
      const tl = i18n.getFixedT(lng, 'chat');
      for (const key of SYSTEM_KEYS) {
        const text = systemText({ systemKey: key, systemParams: { name: 'X', seats: 2, amount: 1000, per: 'trip' } }, tl, createFormat(lng, 'auto'));
        expect(text).not.toBe('');
        expect(text).not.toContain('system.');
      }
    }
  });
});
