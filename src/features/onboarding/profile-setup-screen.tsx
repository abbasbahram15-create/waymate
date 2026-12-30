import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { onboardingHref } from '@/components/navigation/onboarding';
import { Avatar, Button, Card, Icon, Text, TextField, useToast, type IconSpec } from '@/components/ui';
import { isServiceError } from '@/services/contracts';
import { useUpdateMe } from '@/services/queries';
import { nextOnboardingStep, useSessionStore } from '@/stores/session-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useTheme } from '@/theme';
import { avatarColors, radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';
import { logger } from '@/utils/logger';
import { sanitizeText } from '@/utils/validation';

import { OnboardingFrame } from './onboarding-frame';
import { noWebOutline } from './web-style';

type Usage = 'rider' | 'driver' | 'both';
const USAGES: readonly { value: Usage; icon: IconSpec }[] = [
  { value: 'rider', icon: { name: 'person' } },
  { value: 'driver', icon: { name: 'car-sport' } },
  { value: 'both', icon: { name: 'swap-horizontal' } },
];
const NAME_MIN = 2;
const NAME_MAX = 40;

export function ProfileSetupScreen() {
  const { t } = useTranslation('onboarding');
  const { t: te } = useTranslation('errors');
  const { t: tc } = useTranslation('common');
  const theme = useTheme();
  const toast = useToast();
  const update = useUpdateMe();
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [usage, setUsage] = useState<Usage>('rider');

  const clean = sanitizeText(name, NAME_MAX);
  const length = Array.from(clean).length;
  const valid = length >= NAME_MIN && length <= NAME_MAX;

  const pickPhoto = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
      if (!result.canceled && result.assets[0]) setPhoto(result.assets[0].uri);
    } catch (e) {
      logger.warn('Photo picker failed', e);
      toast.show({ message: t('profileSetup.photo.failed'), tone: 'danger' });
    }
  };

  const save = async () => {
    setTouched(true);
    if (!valid || update.isPending) return;
    try {
      await update.mutateAsync({ displayName: clean, ...(photo ? { avatarUrl: photo } : {}) });
      haptic('success');
      const store = useSessionStore.getState();
      store.markProfileComplete();
      const s = useSessionStore.getState();
      const step = nextOnboardingStep(
        { status: s.status, welcomeSeen: s.welcomeSeen, profileComplete: s.profileComplete, permissionsSeen: s.permissionsSeen },
        useSettingsStore.getState().language,
      );
      if (step) router.replace(onboardingHref(step));
    } catch (e) {
      haptic('error');
      toast.show({ message: te(isServiceError(e) ? e.code : 'unknown'), tone: 'danger' });
    }
  };

  return (
    <OnboardingFrame
      testID="profile-setup-screen"
      title={t('profileSetup.title')}
      subtitle={t('profileSetup.subtitle')}
      footer={<Button title={t('profileSetup.continue')} onPress={() => void save()} size="lg" fullWidth loading={update.isPending} disabled={!valid} testID="profile-continue" />}
    >
      <View style={styles.photo}>
        <Avatar name={clean || '?'} color={avatarColors[0]} uri={photo} size={96} />
        <View style={styles.photoActions}>
          <Button
            title={photo ? t('profileSetup.photo.change') : t('profileSetup.photo.add')}
            variant="tertiary"
            size="sm"
            icon={{ name: 'camera' }}
            onPress={() => void pickPhoto()}
            testID="profile-photo"
          />
          {photo ? <Button title={t('profileSetup.photo.remove')} variant="ghost" size="sm" onPress={() => setPhoto(null)} /> : null}
          {!photo ? (
            <Text variant="caption" color="textTertiary">
              {tc('states.optional')}
            </Text>
          ) : null}
        </View>
      </View>

      <TextField
        label={t('profileSetup.name.label')}
        value={name}
        onChangeText={setName}
        onBlur={() => setTouched(true)}
        placeholder={t('profileSetup.name.placeholder')}
        hint={t('profileSetup.name.hint')}
        error={touched && name.length > 0 && !valid ? t('profileSetup.name.error') : null}
        maxLength={NAME_MAX * 2}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        inputStyle={noWebOutline}
        testID="profile-name"
      />

      <View style={styles.usage}>
        <Text variant="headline" accessibilityRole="header">
          {t('profileSetup.usage.title')}
        </Text>
        {USAGES.map(({ value, icon }) => {
          const selected = usage === value;
          return (
            <Card
              key={value}
              variant="outlined"
              padding="md"
              onPress={() => setUsage(value)}
              accessibilityLabel={`${t(`profileSetup.usage.${value}.title`)}. ${t(`profileSetup.usage.${value}.hint`)}`}
              testID={`usage-${value}`}
              style={[styles.card, selected && { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft }]}
            >
              <View style={styles.cardRow}>
                <Icon {...icon} size={24} color={selected ? 'primary' : 'textSecondary'} />
                <View style={styles.cardText}>
                  <Text variant="bodyStrong">{t(`profileSetup.usage.${value}.title`)}</Text>
                  <Text variant="caption" color="textSecondary">
                    {t(`profileSetup.usage.${value}.hint`)}
                  </Text>
                </View>
                {selected ? <Icon name="checkmark-circle" size={24} color="primary" /> : null}
              </View>
            </Card>
          );
        })}
        {usage !== 'rider' ? (
          <Text variant="caption" color="textSecondary">
            {t('profileSetup.usage.driverNote')}
          </Text>
        ) : null}
      </View>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  photo: { alignItems: 'center', gap: spacing.sm },
  photoActions: { alignItems: 'center', gap: spacing.xxs },
  usage: { gap: spacing.sm },
  card: { borderWidth: 2, borderRadius: radius.lg },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40 },
  cardText: { flex: 1, gap: 2 },
});
