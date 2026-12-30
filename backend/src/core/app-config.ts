/**
 * Kill switches and settings staff can change without a release (`app.app_config`, docs/BACKEND_PLAN.md §11):
 * pause sign-ups, reports or bookings during an incident, or turn a report type off.
 */
import { ServiceError } from '@/services/contracts';
import type { ReportType } from '@/services/types';

import type { RequestContext } from './context';

export interface AppConfigValues {
  enabled_report_types: ReportType[];
  signups_enabled: boolean;
  reports_enabled: boolean;
  bookings_enabled: boolean;
  unverified_drivers_can_post: boolean;
}

export const APP_CONFIG_DEFAULTS: AppConfigValues = {
  enabled_report_types: ['traffic', 'police', 'accident', 'hazard', 'checkpoint', 'closure'],
  signups_enabled: true,
  reports_enabled: true,
  bookings_enabled: true,
  unverified_drivers_can_post: true,
};

export async function appConfig<K extends keyof AppConfigValues>(ctx: RequestContext, key: K): Promise<AppConfigValues[K]> {
  const [row] = await ctx.tx<{ value: AppConfigValues[K] }[]>`select value from app.app_config where key = ${key}`;
  return row ? row.value : APP_CONFIG_DEFAULTS[key];
}

/** Throws `forbidden` when the switch is off. */
export async function requireEnabled(
  ctx: RequestContext,
  key: 'signups_enabled' | 'reports_enabled' | 'bookings_enabled',
  message: string,
): Promise<void> {
  if (!(await appConfig(ctx, key))) throw new ServiceError('forbidden', message, { details: { paused: key } });
}
