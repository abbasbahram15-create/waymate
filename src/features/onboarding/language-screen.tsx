import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Icon, Text } from '@/components/ui';
import { LANGUAGE_NATIVE_NAMES, SUPPORTED_LANGUAGES } from '@/config/app';
import { useAppLanguage } from '@/i18n/use-app-language';
import type { LanguageCode } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { logger } from '@/utils/logger';

import { OnboardingFrame } from './onboarding-frame';

/** A short hello written in each language itself, so every card reads naturally to its own speakers. */
const GREETINGS: Record<LanguageCode, string> = { en: 'Welcome', ar: 'أهلاً بك', ckb: 'بەخێربێیت' };
const ORDER: readonly LanguageCode[] = ['en', 'ar', 'ckb'].filter((l): l is LanguageCode => SUPPORTED_LANGUAGES.includes(l as LanguageCode));

export function LanguageScreen() {
  const { t } = useTranslation('onboarding');
  const { t: tc } = useTranslation('common');
  const theme = useTheme();
  const { setLanguage } = useAppLanguage();
  const chosen = useSettingsStore((s) => s.language);
  const [applying, setApplying] = useState<LanguageCode | null>(null);

  const choose = async (language: LanguageCode) => {
    if (applying || language === chosen) return;
    setApplying(language);
    try {
      await setLanguage(language);
    } catch (e) {
      logger.warn('Could not switch language', e);
    } finally {
      setApplying(null);
    }
  };

  return (
    <OnboardingFrame
      title={t('language.title')}
      subtitle={t('language.subtitle')}
      testID="language-screen"
      footer={
        <Button
          title={applying ? t('language.applying') : tc('actions.continue')}
          onPress={() => router.push('/welcome')}
          size="lg"
          fullWidth
          disabled={!chosen || applying !== null}
          loading={applying !== null}
          testID="language-continue"
          iconFlipInRTL
          icon={{ name: 'arrow-forward' }}
          iconPosition="end"
        />
      }
    >
      <View style={styles.list}>
        {ORDER.map((code) => {
          const selected = chosen === code;
          return (
            <Card
              key={code}
              variant="outlined"
              padding="lg"
              onPress={() => void choose(code)}
              accessibilityLabel={`${LANGUAGE_NATIVE_NAMES[code]}, ${GREETINGS[code]}`}
              testID={`language-${code}`}
              style={[styles.card, selected && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft }]}
            >
              <View style={styles.row}>
                <View style={styles.text}>
                  <Text variant="headline">
                    {LANGUAGE_NATIVE_NAMES[code]}
                  </Text>
                  <Text variant="callout" color="textSecondary">
                    {GREETINGS[code]}
                  </Text>
                </View>
                <View style={[styles.radio, { borderColor: selected ? theme.colors.primary : theme.colors.border, backgroundColor: selected ? theme.colors.primary : 'transparent' }]}>
                  {selected ? <Icon name="checkmark" size={18} color="onPrimary" /> : null}
                </View>
              </View>
            </Card>
          );
        })}
      </View>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  card: { borderWidth: 2, borderRadius: radius.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  text: { flex: 1, gap: 2 },
  radio: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
