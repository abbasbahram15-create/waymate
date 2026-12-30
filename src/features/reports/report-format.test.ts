import { REPORT_SUBTYPES } from '@/services/rules/reports';
import type { HazardReport } from '@/services/types';

import { filterEnabledReports, isMoving, reportOpacity, subtypesFor } from './report-format';

const created = '2026-12-14T10:00:00.000Z';
const expires = '2026-12-14T11:00:00.000Z';
const at = (iso: string) => new Date(iso).getTime();

describe('reportOpacity', () => {
  const r = { createdAt: created, expiresAt: expires };
  it('is 1 at creation', () => expect(reportOpacity(r, at(created))).toBe(1));
  it('is 0.55 at expiry', () => expect(reportOpacity(r, at(expires))).toBeCloseTo(0.55, 5));
  it('is about 0.775 at half-life', () => expect(reportOpacity(r, at('2026-12-14T10:30:00.000Z'))).toBeCloseTo(0.775, 5));
  it('clamps before creation and after expiry', () => {
    expect(reportOpacity(r, at(created) - 5000)).toBe(1);
    expect(reportOpacity(r, at(expires) + 5000)).toBeCloseTo(0.55, 5);
  });
});

describe('subtypes', () => {
  it('lists hazard subtypes in the planned order', () => {
    expect(subtypesFor('hazard')).toEqual([
      'hazard_object',
      'hazard_pothole',
      'hazard_stopped_vehicle',
      'hazard_flood',
      'hazard_dust',
      'hazard_fog',
      'hazard_construction',
    ]);
    expect(subtypesFor('hazard')).toBe(REPORT_SUBTYPES.hazard);
  });
});

describe('filterEnabledReports', () => {
  it('drops types missing from ENABLED_REPORT_TYPES', () => {
    jest.isolateModules(() => {
      jest.doMock('@/config/app', () => ({ ENABLED_REPORT_TYPES: ['traffic', 'accident'] }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('./report-format') as typeof import('./report-format');
      const list = [{ type: 'police' }, { type: 'traffic' }, { type: 'checkpoint' }] as HazardReport[];
      expect(mod.filterEnabledReports(list).map((x) => x.type)).toEqual(['traffic']);
    });
    expect(filterEnabledReports([{ type: 'police' }] as HazardReport[])).toHaveLength(1);
  });
});

describe('isMoving', () => {
  it('is true above 10 km/h only', () => {
    expect(isMoving(undefined)).toBe(false);
    expect(isMoving(10)).toBe(false);
    expect(isMoving(11)).toBe(true);
  });
});
