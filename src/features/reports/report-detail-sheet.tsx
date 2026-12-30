import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, Sheet, Text, useConfirm, useToast } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useRemoveReport, useThankReport, useVoteReport } from '@/services/queries';
import { levelForPoints } from '@/services/rules/reputation';
import type { HazardReport, LatLng, ReportVote } from '@/services/types';
import { useTheme } from '@/theme';
import { onReportColors, radius, reportColors, spacing } from '@/theme/tokens';
import { distanceM } from '@/utils/geo';

import { ReportGlyph } from './report-icons';

export interface ReportDetailSheetProps {
  report: HazardReport | null;
  onClose: () => void;
  /** Where I am, for "5 min ago · 1.2 km". */
  from?: LatLng;
}

/** Title, age and distance, road, reporter and level, counts, votes, thanks, and Remove for my own report. */
export function ReportDetailSheet({ report, onClose, from }: ReportDetailSheetProps) {
  // Keep the last report while the sheet slides out.
  const [last, setLast] = useState<HazardReport | null>(report);
  if (report && report !== last) setLast(report);
  const shown = report ?? last;
  return (
    <Sheet visible={report != null} onClose={onClose} snap="auto" testID="report-detail-sheet" title={undefined}>
      {shown ? <Body report={shown} from={from} onClose={onClose} /> : null}
    </Sheet>
  );
}

function Body({ report, from, onClose }: { report: HazardReport; from?: LatLng; onClose: () => void }) {
  const { t } = useTranslation('reports');
  const f = useFormat();
  const theme = useTheme();
  const c = theme.colors;
  const confirm = useConfirm();
  const toast = useToast();
  const vote = useVoteReport();
  const thank = useThankReport();
  const remove = useRemoveReport();

  const title = report.subtype ? `${t(`types.${report.type}`)} · ${t(`subtypes.${report.subtype}`)}` : t(`types.${report.type}`);
  const ago = f.relativeTime(report.createdAt);
  const meta = from ? t('detail.agoAway', { ago, distance: f.distance(distanceM(from, report.location)) }) : t('detail.agoOnly', { ago });
  const level = t(`level.${levelForPoints(report.reporter.reputation).level}`);

  const castVote = (v: ReportVote) => {
    if (report.myVote === v) return;
    vote.mutate({ reportId: report.id, vote: v });
  };

  const onRemove = async () => {
    const ok = await confirm({ title: t('detail.removeTitle'), message: t('detail.removeBody'), confirmLabel: t('detail.remove'), destructive: true });
    if (!ok) return;
    onClose();
    remove.mutate(report.id, { onSuccess: () => toast.show({ message: t('detail.removed'), tone: 'neutral' }) });
  };

  return (
    <View style={styles.body}>
      <View style={styles.head}>
        <View style={[styles.disc, { backgroundColor: reportColors[report.type] }]}>
          <ReportGlyph type={report.type} size={32} color={onReportColors[report.type]} />
        </View>
        <View style={styles.headText}>
          <Text variant="headline" accessibilityRole="header">
            {title}
          </Text>
          <Text variant="callout" color="textSecondary" testID="report-detail-meta">
            {meta}
          </Text>
          {report.roadName ? (
            <Text variant="callout" color="textSecondary" numberOfLines={1}>
              {report.roadName}
            </Text>
          ) : null}
        </View>
      </View>

      {report.note ? (
        <Text variant="body" style={[styles.note, { backgroundColor: c.surfaceAlt }]}>
          {report.note}
        </Text>
      ) : null}

      <View style={styles.reporter}>
        <Avatar name={report.reporter.alias} color={report.reporter.avatarColor} size={40} />
        <View style={styles.headText}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {report.mine ? t('detail.mine') : t('detail.reportedBy', { alias: report.reporter.alias })}
          </Text>
          <Text variant="caption" color="textSecondary" testID="report-detail-level">
            {t('detail.level', { level })}
          </Text>
        </View>
      </View>

      <View style={styles.counts}>
        <Text variant="callout" color="success" weight="600">
          {t('detail.confirmed', { n: f.number(report.stillThereCount) })}
        </Text>
        <Text variant="callout" color="textSecondary" weight="600">
          {t('detail.denied', { n: f.number(report.notThereCount) })}
        </Text>
        <Text variant="callout" color="textSecondary" weight="600">
          {t('detail.thanksCount', { n: f.number(report.thanksCount) })}
        </Text>
      </View>

      {report.mine ? (
        <Button title={t('detail.remove')} onPress={() => void onRemove()} variant="danger" icon={{ name: 'trash-outline' }} fullWidth testID="report-remove" />
      ) : (
        <View style={styles.actions}>
          <View style={styles.row}>
            <Button
              title={t('detail.stillThere')}
              onPress={() => castVote('still_there')}
              variant={report.myVote === 'still_there' ? 'primary' : 'secondary'}
              icon={{ name: 'checkmark-circle-outline' }}
              style={styles.flex}
              testID="report-still-there"
            />
            <Button
              title={t('detail.notThere')}
              onPress={() => castVote('not_there')}
              variant={report.myVote === 'not_there' ? 'primary' : 'secondary'}
              icon={{ name: 'close-circle-outline' }}
              style={styles.flex}
              testID="report-not-there"
            />
          </View>
          <Button
            title={report.iThanked ? t('detail.thanked') : t('detail.thanks')}
            onPress={() => thank.mutate(report.id)}
            variant="tertiary"
            icon={{ name: report.iThanked ? 'heart' : 'heart-outline' }}
            disabled={report.iThanked}
            fullWidth
            testID="report-thank"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  headText: { flex: 1, gap: 2 },
  disc: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  note: { padding: spacing.sm, borderRadius: radius.md },
  reporter: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xxs },
  actions: { gap: spacing.xs },
  row: { flexDirection: 'row', gap: spacing.xs },
  flex: { flex: 1 },
});
