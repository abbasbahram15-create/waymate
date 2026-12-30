/** The trip a chat is about: "Tomorrow, 7:30 AM" and "Karrada to Mansour". */
import type { TFunction } from 'i18next';

import type { Formatters } from '@/i18n/format';
import type { Trip } from '@/services/types';

export function tripWhen(trip: Pick<Trip, 'date' | 'departureTime'>, f: Formatters): string {
  return f.join([f.dayLabel(trip.date), f.tripTime(trip.departureTime)]);
}

export function tripRoute(trip: Pick<Trip, 'from' | 'to'>, t: TFunction<'chat'>): string {
  return t('trip.route', { from: trip.from.label, to: trip.to.label });
}
