import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Chip, Sheet, Text, TextField } from '@/components/ui';
import type { LatLng, ReportSubtype, ReportType } from '@/services/types';
import { spacing } from '@/theme/tokens';

import { enabledReportTypes, subtypesFor } from './report-format';
import { ReportTile } from './report-tile';
import { useSendReport } from './use-send-report';

export interface ReportSheetProps {
  visible: boolean;
  onClose: () => void;
  location: LatLng;
  heading?: number;
  /** Driving faster than 10 km/h: no note field, nothing to type. */
  moving: boolean;
}

const NOTE_MAX = 140;

/** Two taps from the map: pick a tile, press Send. Subtypes and a note are optional extras. */
export function ReportSheet({ visible, onClose, location, heading, moving }: ReportSheetProps) {
  const { t } = useTranslation('reports');
  const { send } = useSendReport();
  const [type, setType] = useState<ReportType | null>(null);
  const [subtype, setSubtype] = useState<ReportSubtype | null>(null);
  const [note, setNote] = useState('');

  const reset = () => {
    setType(null);
    setSubtype(null);
    setNote('');
  };

  const pick = (next: ReportType) => {
    setType(next);
    setSubtype(null);
  };

  const submit = () => {
    if (!type) return;
    const cleaned = note.trim();
    const input = { type, subtype: subtype ?? undefined, location, heading, note: !moving && cleaned ? cleaned : undefined };
    // Close first so the toast is not hidden behind the sheet, then send.
    onClose();
    void send(input);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismissed={reset}
      title={t('sheet.title')}
      snap="auto"
      testID="report-sheet"
      footer={<Button title={t('sheet.send')} onPress={submit} disabled={!type} variant="accent" size="lg" fullWidth testID="report-send" />}
    >
      <View style={styles.body}>
        <Text variant="callout" color="textSecondary">
          {t('sheet.tilesHint')}
        </Text>
        <View style={styles.grid}>
          {enabledReportTypes().map((tp) => (
            <ReportTile key={tp} type={tp} selected={type === tp} onPress={() => pick(tp)} />
          ))}
        </View>

        {type ? (
          <View style={styles.group} testID="report-subtypes">
            <Text variant="bodyStrong" color="textSecondary">
              {t('sheet.subtypeTitle')}
            </Text>
            <View style={styles.chips}>
              {subtypesFor(type).map((st) => (
                <Chip key={st} label={t(`subtypes.${st}`)} selected={subtype === st} onPress={() => setSubtype(subtype === st ? null : st)} testID={`report-subtype-${st}`} />
              ))}
            </View>
          </View>
        ) : null}

        {type && !moving ? (
          <TextField
            label={t('sheet.noteLabel')}
            placeholder={t('sheet.notePlaceholder')}
            value={note}
            onChangeText={setNote}
            maxLength={NOTE_MAX}
            counter
            testID="report-note"
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  group: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
