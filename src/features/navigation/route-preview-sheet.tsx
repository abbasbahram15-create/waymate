/**
 * The card under the map once a destination is chosen: arrival time, duration, distance, main roads,
 * reports on the route, route alternatives and the actions (Go, Steps, Share ETA, Demo drive).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Share, StyleSheet, View } from 'react-native';

import { Banner, Button, Chip, FloatingPanel, Icon, IconButton, Sheet, Skeleton, Text, errorCodeOf, useToast } from '@/components/ui';
import { IS_DEMO } from '@/config/app';
import { isolateAuto, useFormat } from '@/i18n/format';
import type { Place, Route } from '@/services/types';
import { spacing } from '@/theme/tokens';

import { StepsList } from './components/steps-list';
import { placeName } from './components/place-row';
import { useNow } from './use-now';
import { useSettingsStore } from '@/stores/settings-store';

export interface RoutePreviewSheetProps {
  destination: Place;
  routes: readonly Route[];
  selectedId: string | null;
  loading: boolean;
  error?: unknown;
  onRetry: () => void;
  onSelect: (id: string) => void;
  onClose: () => void;
  onGo: () => void;
  onDemo: () => void;
  /** Reports on each route, by route id. */
  reportCounts: Readonly<Record<string, number>>;
  /** Distance from the bottom edge (e.g. above a tab bar). */
  offset?: number;
}

export function RoutePreviewSheet({
  destination,
  routes,
  selectedId,
  loading,
  error,
  onRetry,
  onSelect,
  onClose,
  onGo,
  onDemo,
  reportCounts,
  offset,
}: RoutePreviewSheetProps) {
  const { t } = useTranslation('drive');
  const { t: te } = useTranslation('errors');
  const { t: tc } = useTranslation('common');
  const f = useFormat();
  const toast = useToast();
  const now = useNow();
  const language = useSettingsStore((s) => s.language) ?? 'en';
  const [stepsOpen, setStepsOpen] = useState(false);

  const route = routes.find((r) => r.id === selectedId) ?? routes[0] ?? null;
  const name = placeName(destination, language);
  const eta = route ? new Date(now + route.durationS * 1000) : null;
  const reports = route ? (reportCounts[route.id] ?? 0) : 0;

  const share = async () => {
    if (!route || !eta) return;
    try {
      await Share.share({ message: t('preview.shareText', { name, time: f.clock(eta) }) });
    } catch {
      toast.show({ message: t('preview.shareFailed'), tone: 'warning' });
    }
  };

  return (
    <>
      <FloatingPanel position="bottom" offset={offset} style={styles.panel} testID="route-preview">
        <View style={styles.head}>
          <View style={styles.headText}>
            <Text variant="callout" color="textSecondary" numberOfLines={1}>
              {t('navigate.destination')}
            </Text>
            <Text variant="headline" numberOfLines={2} testID="preview-destination">
              {name}
            </Text>
          </View>
          <IconButton icon={{ name: 'close' }} variant="tonal" onPress={onClose} accessibilityLabel={t('preview.close')} testID="preview-close" />
        </View>

        {loading ? (
          <View style={styles.skeleton} accessibilityLabel={t('preview.finding')} accessibilityLiveRegion="polite">
            <Skeleton height={36} width="55%" />
            <Skeleton height={18} width="80%" />
            <Skeleton height={56} radius={16} />
          </View>
        ) : error || !route ? (
          <View style={styles.error}>
            <Icon name="alert-circle" size={28} color="danger" />
            <Text variant="body" align="center" color="textSecondary">
              {errorCodeOf(error) === 'not_found' ? t('preview.noRouteMessage') : te(errorCodeOf(error))}
            </Text>
            <Button title={tc('actions.retry')} onPress={onRetry} variant="secondary" size="md" />
          </View>
        ) : (
          <>
            {routes.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.options}>
                {routes.map((r, i) => (
                  <Chip
                    key={r.id}
                    label={t('preview.routeOption', { index: f.number(i + 1), duration: f.duration(r.durationS) })}
                    selected={r.id === route.id}
                    onPress={() => onSelect(r.id)}
                    testID={`route-option-${i}`}
                  />
                ))}
              </ScrollView>
            ) : null}

            <View style={styles.summary} accessible accessibilityLabel={`${t('preview.arrive')} ${f.clock(eta as Date)}, ${f.join([f.duration(route.durationS), f.distance(route.distanceM)])}`}>
              <Text variant="display" weight="800" tabular testID="preview-eta" numberOfLines={1} adjustsFontSizeToFit style={styles.eta}>
                {f.clock(eta as Date)}
              </Text>
              <Text variant="bodyStrong" color="textSecondary" tabular>
                {f.join([f.duration(route.durationS), f.distance(route.distanceM)])}
              </Text>
            </View>
            {route.summary ? (
              <Text variant="callout" color="textSecondary" numberOfLines={1}>
                {t('preview.via', { summary: route.summary.split(', ').map(isolateAuto).join(language === 'en' ? ', ' : '، ') })}
              </Text>
            ) : null}
            <View style={styles.reports} testID="preview-reports">
              <Icon name={reports > 0 ? 'alert-circle' : 'checkmark-circle'} size={18} color={reports > 0 ? 'warning' : 'success'} />
              <Text variant="callout" weight="600" color={reports > 0 ? 'warning' : 'textSecondary'}>
                {reports > 0 ? t('preview.reports', { count: reports, n: f.number(reports) }) : t('preview.noReports')}
              </Text>
            </View>
            {route.source === 'fallback' ? <Banner tone="warning" message={t('preview.fallback')} icon={{ name: 'cloud-offline' }} /> : null}

            <View style={styles.actions}>
              <Button title={t('preview.go')} onPress={onGo} size="lg" icon={{ name: 'navigate' }} style={styles.go} testID="preview-go" />
              <Button title={t('preview.steps')} onPress={() => setStepsOpen(true)} size="lg" variant="secondary" testID="preview-steps" />
            </View>
            <View style={styles.secondary}>
              <Button title={t('preview.share')} onPress={share} size="md" variant="ghost" icon={{ name: 'share-outline' }} testID="preview-share" />
              {IS_DEMO ? <Button title={t('preview.demo')} onPress={onDemo} size="md" variant="ghost" icon={{ name: 'play-circle-outline' }} testID="preview-demo" /> : null}
            </View>
          </>
        )}
      </FloatingPanel>

      <Sheet visible={stepsOpen} onClose={() => setStepsOpen(false)} title={t('preview.stepsTitle')} snap="half">
        {route ? (
          <>
            <Text variant="callout" color="textSecondary">
              {t('preview.stepsSummary', { distance: f.distance(route.distanceM), duration: f.duration(route.durationS) })}
            </Text>
            <StepsList route={route} />
          </>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.sm, padding: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headText: { flex: 1 },
  skeleton: { gap: spacing.sm },
  error: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  options: { gap: spacing.xs, paddingVertical: spacing.xxs },
  summary: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, flexWrap: 'wrap' },
  eta: { flexShrink: 1 },
  reports: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  actions: { flexDirection: 'row', gap: spacing.xs },
  go: { flex: 1 },
  secondary: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xs, flexWrap: 'wrap' },
});
