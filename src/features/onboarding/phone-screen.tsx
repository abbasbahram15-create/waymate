import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Text, TextField } from '@/components/ui';
import { COUNTRY_DIAL_CODE } from '@/config/app';
import { isolateLTR } from '@/i18n/format';
import { services } from '@/services';
import { isServiceError } from '@/services/contracts';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';
import { logger } from '@/utils/logger';
import { useIsOnline } from '@/features/chat/use-online';
import { LegalSheet, type LegalKind } from '@/features/settings/legal-sheet';

import { pendingFromRequest, useOnboardingStore } from './onboarding-store';
import { OnboardingFrame } from './onboarding-frame';
import { formatPhoneInput, toE164 } from './phone-format';
import { noWebOutline } from './web-style';

export function PhoneScreen() {
  const { t } = useTranslation('onboarding');
  const { t: te } = useTranslation('errors');
  const theme = useTheme();
  const online = useIsOnline();
  const phoneInput = useOnboardingStore((s) => s.phoneInput);
  const setPhoneInput = useOnboardingStore((s) => s.setPhoneInput);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [legal, setLegal] = useState<LegalKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  const e164 = toE164(phoneInput);
  const showInvalid = touched && phoneInput.length > 0 && !e164;

  const send = async () => {
    if (!e164 || busy) return;
    const existing = useOnboardingStore.getState().pending;
    // Same number, code still fresh: go back to the code screen instead of asking for another one.
    if (existing && existing.phone === e164 && existing.expiresAt > Date.now()) {
      router.push('/verify');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await services.auth.requestCode(e164, { channel: 'whatsapp' });
      useOnboardingStore.getState().setPending(pendingFromRequest(e164, result, Date.now()));
      haptic('success');
      router.push('/verify');
    } catch (e) {
      const code = isServiceError(e) ? e.code : 'unknown';
      logger.warn('Code request failed', code);
      haptic('error');
      setError(te(code));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OnboardingFrame
      testID="phone-screen"
      title={t('phone.title')}
      subtitle={t('phone.subtitle')}
      back
      footer={
        <>
          {!online ? (
            <Text variant="caption" color="textSecondary" align="center">
              {t('phone.offline')}
            </Text>
          ) : null}
          <Button title={t('phone.send')} onPress={() => void send()} size="lg" fullWidth loading={busy} disabled={!e164 || !online} testID="phone-send" />
          <View style={styles.consent}>
            <Text variant="caption" color="textSecondary">
              {t('phone.consent')}
            </Text>
            <LinkText label={t('phone.terms')} onPress={() => setLegal('terms')} />
            <Text variant="caption" color="textSecondary">
              {t('phone.and')}
            </Text>
            <LinkText label={t('phone.privacy')} onPress={() => setLegal('privacy')} />
          </View>
          <LegalSheet kind={legal} onClose={() => setLegal(null)} />
        </>
      }
    >
      <TextField
        label={t('phone.label')}
        value={phoneInput}
        onChangeText={(text) => {
          setError(null);
          setPhoneInput(formatPhoneInput(text));
        }}
        onBlur={() => setTouched(true)}
        placeholder={t('phone.placeholder')}
        keyboardType="phone-pad"
        inputMode="tel"
        textContentType="telephoneNumber"
        autoComplete="tel"
        autoFocus
        direction="ltr"
        error={showInvalid ? t('phone.invalid') : error}
        returnKeyType="done"
        onSubmitEditing={() => void send()}
        inputStyle={noWebOutline}
        testID="phone-input"
        leading={
          <View
            accessible
            accessibilityLabel={t('phone.country')}
            style={[styles.chip, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
          >
            <Text variant="bodyStrong" tabular>
              {isolateLTR(COUNTRY_DIAL_CODE)}
            </Text>
          </View>
        }
      />
    </OnboardingFrame>
  );
}

function LinkText({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="link" accessibilityLabel={label} hitSlop={8} style={styles.link}>
      <Text variant="caption" color="primary" weight="700">
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { borderRadius: radius.sm, borderWidth: 1, paddingHorizontal: spacing.xs, paddingVertical: spacing.xxs },
  consent: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', columnGap: 4, minHeight: 32 },
  link: { minHeight: 32, justifyContent: 'center' },
});
