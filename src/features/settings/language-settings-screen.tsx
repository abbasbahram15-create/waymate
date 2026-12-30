import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Banner, SegmentedControl, Text } from '@/components/ui';
import { LANGUAGE_NATIVE_NAMES } from '@/config/app';
import { useFormat } from '@/i18n/format';
import { useAppLanguage } from '@/i18n/use-app-language';
import type { LanguageCode } from '@/services/types';
import { useSettingsStore, type DigitsPreference } from '@/stores/settings-store';
import { spacing } from '@/theme/tokens';
import { logger } from '@/utils/logger';

import { Group, RadioRow, SettingsPage } from './settings-parts';

const LANGUAGES: readonly LanguageCode[] = ['en', 'ar', 'ckb'];

export function LanguageSettingsScreen() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const { language, setLanguage } = useAppLanguage();
  const digits = useSettingsStore((s) => s.digits);
  const setDigits = useSettingsStore((s) => s.setDigits);

  return (
    <SettingsPage title={t('language.title')} testID="settings-language-screen">
      <Group>
        {LANGUAGES.map((code) => (
          <RadioRow
            key={code}
            title={LANGUAGE_NATIVE_NAMES[code]}
            selected={language === code}
            onPress={() => {
              if (code !== language) setLanguage(code).catch((e: unknown) => logger.warn('Could not switch language', e));
            }}
            testID={`settings-language-${code}`}
          />
        ))}
      </Group>
      <Banner tone="neutral" message={t('language.restart')} />

      <View style={styles.numbers}>
        <Text variant="headline" accessibilityRole="header">
          {t('language.numbers.title')}
        </Text>
        <SegmentedControl<DigitsPreference>
          value={digits}
          onChange={setDigits}
          testID="settings-digits"
          options={[
            { value: 'auto', label: t('language.numbers.auto') },
            { value: 'arab', label: t('language.numbers.arab') },
            { value: 'latn', label: t('language.numbers.latn') },
          ]}
        />
        <Text variant="callout" color="textSecondary">
          {t('language.numbers.preview', { value: f.number(1234567) })}
        </Text>
        <Text variant="caption" color="textSecondary">
          {t('language.numbers.hint')}
        </Text>
      </View>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({ numbers: { gap: spacing.sm } });
