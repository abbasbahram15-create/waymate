import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { Button, IconButton, Text, cardSurface } from '@/components/ui';
import type { HazardReport, ReportVote } from '@/services/types';
import { useTheme } from '@/theme';
import { layout, onReportColors, radius, reportColors, spacing } from '@/theme/tokens';

import { STILL_THERE_AUTO_DISMISS_MS, filterEnabledReports } from './report-format';
import { ReportGlyph } from './report-icons';

export interface StillTherePromptProps {
  /** The report to ask about (the nearest unvoted one). Null shows nothing. */
  report: HazardReport | null;
  onAnswer: (vote: ReportVote, report: HazardReport) => void;
}

/** "Police still there?" with two big buttons. Closes by itself after 8 s and is not asked again for that report. */
export function StillTherePrompt({ report, onAnswer }: StillTherePromptProps) {
  const { t } = useTranslation('reports');
  const theme = useTheme();
  const [done, setDone] = useState<readonly string[]>([]);
  const candidate = report && filterEnabledReports([report]).length > 0 && !done.includes(report.id) ? report : null;
  const id = candidate?.id;

  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => setDone((d) => [...d, id]), STILL_THERE_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [id]);

  if (!candidate) return null;
  const type = t(`types.${candidate.type}`);
  const answer = (vote: ReportVote) => {
    setDone((d) => [...d, candidate.id]);
    onAnswer(vote, candidate);
  };

  return (
    <Animated.View
      entering={FadeInDown.duration(240)}
      exiting={FadeOutDown.duration(180)}
      style={[styles.card, cardSurface(theme, 'elevated'), theme.scheme === 'light' && { boxShadow: theme.shadows.raised }]}
      accessibilityViewIsModal={false}
      accessibilityLabel={t('stillThere.a11y', { type })}
      testID="still-there-prompt"
    >
      <View style={styles.head}>
        <View style={[styles.disc, { backgroundColor: reportColors[candidate.type] }]}>
          <ReportGlyph type={candidate.type} size={24} color={onReportColors[candidate.type]} />
        </View>
        <Text variant="bodyStrong" weight="700" style={styles.title} numberOfLines={2}>
          {t('stillThere.title', { type })}
        </Text>
        <IconButton
          icon={{ name: 'close' }}
          accessibilityLabel={t('stillThere.dismiss')}
          onPress={() => setDone((d) => [...d, candidate.id])}
          testID="still-there-dismiss"
        />
      </View>
      <View style={styles.row}>
        <Button title={t('stillThere.yes')} onPress={() => answer('still_there')} variant="primary" style={styles.flex} testID="still-there-yes" />
        <Button title={t('stillThere.no')} onPress={() => answer('not_there')} variant="secondary" style={styles.flex} testID="still-there-no" />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: spacing.sm, gap: spacing.sm, width: '100%', maxWidth: layout.maxContentWidth },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  disc: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.xs },
  flex: { flex: 1 },
});
