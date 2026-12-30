/** Plain-language terms and privacy summaries in a sheet (phone screen and About). */
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Sheet, Text } from '@/components/ui';
import { spacing } from '@/theme/tokens';

export type LegalKind = 'terms' | 'privacy';

export interface LegalSheetProps {
  kind: LegalKind | null;
  onClose(): void;
}

export function LegalSheet({ kind, onClose }: LegalSheetProps) {
  const { t } = useTranslation('settings');
  // Keeps the last text while the sheet closes.
  const shown: LegalKind = kind ?? 'terms';
  return (
    <Sheet
      visible={kind !== null}
      onClose={onClose}
      title={t(`legal.${shown}.title`)}
      snap="auto"
      footer={<Button title={t('legal.close')} variant="secondary" onPress={onClose} fullWidth />}
    >
      <View style={styles.body}>
        {(['p1', 'p2', 'p3', 'p4'] as const).map((key) => (
          <Text key={key} variant="body" color={key === 'p4' ? 'textSecondary' : 'text'}>
            {t(`legal.${shown}.${key}`)}
          </Text>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ body: { gap: spacing.sm, paddingBottom: spacing.md } });
