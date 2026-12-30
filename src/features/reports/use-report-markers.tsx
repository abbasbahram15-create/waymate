import { useTranslation } from 'react-i18next';

import { MAP_PIN_ANCHOR, type MapMarker } from '@/components/map';
import { useFormat } from '@/i18n/format';
import type { HazardReport } from '@/services/types';
import { useNow } from '@/features/navigation/use-now';

import { filterEnabledReports, reportOpacity } from './report-format';
import { ReportPin } from './report-pin';

export interface UseReportMarkersOptions {
  onPress: (report: HazardReport) => void;
  /** Bigger touch targets while navigating. */
  minTouchSize?: number;
  /** Highlights one pin (its detail sheet is open). */
  selectedId?: string | null;
}

/**
 * Map markers for road reports. Types missing from ENABLED_REPORT_TYPES never get a pin; pins fade with age
 * (refreshed every minute) and carry a ring on my own reports.
 */
export function useReportMarkers(reports: readonly HazardReport[] | undefined, { onPress, minTouchSize, selectedId }: UseReportMarkersOptions): MapMarker[] {
  const { t } = useTranslation('reports');
  const f = useFormat();
  const now = useNow(60_000);
  const nowDate = new Date(now);
  return filterEnabledReports(reports ?? []).map((report) => {
    // Quantised to 5 % steps so native maps only redraw a pin when it visibly changes.
    const opacity = Math.round(reportOpacity(report, now) * 20) / 20;
    const selected = selectedId === report.id;
    return {
      id: `report:${report.id}`,
      coordinate: report.location,
      anchor: MAP_PIN_ANCHOR,
      zIndex: selected ? 4 : 2,
      version: `${report.type}:${opacity}:${report.mine ? 'm' : ''}:${selected ? 's' : ''}:${minTouchSize ?? ''}`,
      accessibilityLabel: t('pin.a11y', { type: t(`types.${report.type}`), ago: f.relativeTime(report.createdAt, nowDate) }),
      onPress: () => onPress(report),
      render: () => <ReportPin type={report.type} opacity={opacity} mine={report.mine} selected={selected} minTouchSize={minTouchSize} />,
    };
  });
}
