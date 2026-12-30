import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Banner, Button, Text, useToast } from '@/components/ui';
import { useIsOnline } from '@/features/chat/use-online';
import { useFormat } from '@/i18n/format';
import { services } from '@/services';
import { isServiceError } from '@/services/contracts';
import type { OtpChannel } from '@/services/types';
import { nextOnboardingStep, useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';
import { logger } from '@/utils/logger';

import { onboardingHref } from '@/components/navigation/onboarding';

import { CodeInput } from './code-input';
import { OnboardingFrame } from './onboarding-frame';
import { pendingFromRequest, useOnboardingStore } from './onboarding-store';
import { useNow } from './use-now';

/** 60 s is the server's own pause; the lockout length comes from the server when it says so. */
const DEFAULT_LOCKOUT_S = 15 * 60;

function mmss(seconds: number, digits: (s: string) => string): string {
  const s = Math.max(0, Math.ceil(seconds));
  const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return digits(text);
}

export function VerifyScreen() {
  const { t } = useTranslation('onboarding');
  const { t: te } = useTranslation('errors');
  const f = useFormat();
  const toast = useToast();
  const online = useIsOnline();
  const pending = useOnboardingStore((s) => s.pending);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const finished = useRef(false);

  const now = useNow(Boolean(pending));
  const resendLeft = pending ? Math.max(0, (pending.resendAt - now) / 1000) : 0;
  const lockLeft = pending ? Math.max(0, (pending.lockedUntil - now) / 1000) : 0;
  const isLocked = lockLeft > 0;

  useEffect(() => {
    // Opened without a code request (e.g. after a restart): back to the phone screen.
    if (!pending && !finished.current) router.replace('/phone');
  }, [pending]);

  if (!pending) return null;

  // Non-breaking spaces keep the number on one line.
  const phoneText = f.phone(pending.phone).replace(/ /g, '\u00A0');
  const sentBy = pending.channel ?? 'unknown';

  const lock = (seconds: number) => {
    useOnboardingStore.getState().lock(Date.now() + seconds * 1000);
    setCode('');
  };

  const submit = async (value: string) => {
    if (checking || isLocked) return;
    setChecking(true);
    setMessage(null);
    try {
      const { session, isNewUser } = await services.auth.verifyCode(pending.requestId, value);
      haptic('success');
      const store = useSessionStore.getState();
      store.setSignedIn(session.userId, { profileComplete: !isNewUser });
      finished.current = true;
      useOnboardingStore.getState().reset();
      const after = useSessionStore.getState();
      const step = nextOnboardingStep(
        { status: after.status, welcomeSeen: after.welcomeSeen, profileComplete: after.profileComplete, permissionsSeen: after.permissionsSeen },
        useSettingsStore.getState().language,
      );
      // `null` = onboarding finished: the root guard opens the app by itself.
      if (step) router.replace(onboardingHref(step));
    } catch (e) {
      const errorCode = isServiceError(e) ? e.code : 'unknown';
      logger.warn('Code check failed', errorCode);
      setCode('');
      if (errorCode === 'too_many_attempts') {
        lock(isServiceError(e) && e.retryAfterS ? e.retryAfterS : DEFAULT_LOCKOUT_S);
      } else if (errorCode === 'code_invalid') {
        const left = isServiceError(e) ? Number(e.details?.attemptsLeft) : NaN;
        setMessage(Number.isFinite(left) ? t('verify.wrong', { left: f.number(left) }) : te('code_invalid'));
      } else {
        setMessage(te(errorCode));
      }
    } finally {
      setChecking(false);
    }
  };

  const requestAgain = async (channel: OtpChannel) => {
    if (requesting) return;
    setRequesting(true);
    setMessage(null);
    try {
      const result = await services.auth.requestCode(pending.phone, { channel });
      useOnboardingStore.getState().setPending(pendingFromRequest(pending.phone, result, Date.now()));
      setCode('');
      toast.show({ message: t('verify.sentAgain'), tone: 'success' });
    } catch (e) {
      const errorCode = isServiceError(e) ? e.code : 'unknown';
      if (errorCode === 'too_many_attempts') lock(isServiceError(e) && e.retryAfterS ? e.retryAfterS : DEFAULT_LOCKOUT_S);
      else setMessage(te(errorCode));
    } finally {
      setRequesting(false);
    }
  };

  const canResend = resendLeft <= 0 && !isLocked;

  return (
    <OnboardingFrame
      testID="verify-screen"
      title={t('verify.title')}
      subtitle={t(`verify.sentBy.${sentBy}`, { phone: phoneText })}
      back
    >
      {pending.demoCode ? (
        <Banner
          tone="accent"
          title={t('verify.demo.title')}
          message={t('verify.demo.message', { code: f.digits(pending.demoCode) })}
          action={{ label: t('verify.demo.fill'), onPress: () => { setCode(pending.demoCode ?? ''); void submit(pending.demoCode ?? ''); } }}
          testID="verify-demo"
        />
      ) : null}

      <View style={styles.codeBlock}>
        <CodeInput
          value={code}
          onChange={(v) => {
            setCode(v);
            if (message) setMessage(null);
          }}
          onComplete={(v) => void submit(v)}
          error={Boolean(message) && !isLocked}
          disabled={checking || isLocked}
          accessibilityLabel={t('verify.codeLabel')}
        />
        {checking ? (
          <Text variant="callout" color="textSecondary" align="center">
            {t('verify.checking')}
          </Text>
        ) : message ? (
          <Text variant="callout" color="danger" align="center" accessibilityLiveRegion="polite" testID="verify-error">
            {message}
          </Text>
        ) : null}
      </View>

      {isLocked ? (
        <Banner tone="danger" title={t('verify.lockedTitle')} message={t('verify.locked', { time: mmss(lockLeft, f.digits) })} testID="verify-locked" />
      ) : null}

      {!online ? (
        <Text variant="caption" color="textSecondary" align="center">
          {t('verify.offline')}
        </Text>
      ) : null}

      <View style={styles.actions}>
        {canResend ? (
          <>
            <Button title={t('verify.resend')} variant="secondary" onPress={() => void requestAgain(pending.channel ?? 'whatsapp')} loading={requesting} fullWidth testID="verify-resend" />
            {pending.channel !== 'sms' ? (
              <Button title={t('verify.sendSms')} variant="tertiary" onPress={() => void requestAgain('sms')} disabled={requesting} fullWidth testID="verify-sms" />
            ) : null}
          </>
        ) : !isLocked ? (
          <Text variant="callout" color="textSecondary" align="center" testID="verify-countdown">
            {t('verify.resendIn', { time: mmss(resendLeft, f.digits) })}
          </Text>
        ) : null}
        <Button title={t('verify.change')} variant="ghost" onPress={() => router.back()} fullWidth testID="verify-change" />
      </View>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  codeBlock: { gap: spacing.md },
  actions: { gap: spacing.xs },
});
