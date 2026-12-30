import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Icon, Illustration, Text, type IconSpec, type IllustrationName } from '@/components/ui';
import { refreshLocationPermission, requestLocationPermission } from '@/services/location';
import { ensureNotificationPermission, hasNotificationPermission } from '@/services/notifications';
import { useLocationStore } from '@/stores/location-store';
import { useSessionStore } from '@/stores/session-store';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { OnboardingFrame } from './onboarding-frame';

type Answer = 'idle' | 'asking' | 'on' | 'denied';

export function PermissionsScreen() {
  const { t } = useTranslation('onboarding');
  const markPermissionsSeen = useSessionStore((s) => s.markPermissionsSeen);
  const permission = useLocationStore((s) => s.permission);
  const [location, setLocation] = useState<Answer>('idle');
  const [notifications, setNotifications] = useState<Answer>('idle');

  useEffect(() => {
    void refreshLocationPermission();
    void hasNotificationPermission().then((granted) => {
      if (granted) setNotifications('on');
    });
  }, []);

  const locationState: Answer = permission === 'granted' ? 'on' : location;

  const askLocation = async () => {
    setLocation('asking');
    const result = await requestLocationPermission();
    haptic(result === 'granted' ? 'success' : 'warning');
    setLocation(result === 'granted' ? 'on' : 'denied');
  };

  const askNotifications = async () => {
    setNotifications('asking');
    const granted = await ensureNotificationPermission();
    haptic(granted ? 'success' : 'warning');
    setNotifications(granted ? 'on' : 'denied');
  };

  const anyOn = locationState === 'on' || notifications === 'on';

  return (
    <OnboardingFrame
      testID="permissions-screen"
      title={t('permissions.title')}
      subtitle={t('permissions.subtitle')}
      footer={
        <Button
          title={anyOn ? t('permissions.start') : t('permissions.notNow')}
          variant={anyOn ? 'primary' : 'secondary'}
          onPress={markPermissionsSeen}
          size="lg"
          fullWidth
          testID="permissions-finish"
        />
      }
    >
      <PermissionCard
        art="location"
        icon={{ name: 'location' }}
        title={t('permissions.location.title')}
        body={t('permissions.location.body')}
        action={t('permissions.location.allow')}
        onText={t('permissions.location.on')}
        deniedText={t('permissions.location.denied')}
        state={locationState}
        onPress={() => void askLocation()}
        testID="permission-location"
      />
      <PermissionCard
        art="notifications"
        icon={{ name: 'notifications' }}
        title={t('permissions.notifications.title')}
        body={t('permissions.notifications.body')}
        action={t('permissions.notifications.allow')}
        onText={t('permissions.notifications.on')}
        deniedText={t('permissions.notifications.denied')}
        state={notifications}
        onPress={() => void askNotifications()}
        testID="permission-notifications"
      />
    </OnboardingFrame>
  );
}

interface PermissionCardProps {
  art: IllustrationName;
  icon: IconSpec;
  title: string;
  body: string;
  action: string;
  onText: string;
  deniedText: string;
  state: Answer;
  onPress(): void;
  testID: string;
}

function PermissionCard({ art, title, body, action, onText, deniedText, state, onPress, testID }: PermissionCardProps) {
  return (
    <Card variant="elevated" padding="lg" testID={testID}>
      <View style={styles.card}>
        <View style={styles.head}>
          <Illustration name={art} size={72} />
          <View style={styles.text}>
            <Text variant="headline">{title}</Text>
            <Text variant="callout" color="textSecondary">
              {body}
            </Text>
          </View>
        </View>
        {state === 'on' ? (
          <View style={styles.status}>
            <Icon name="checkmark-circle" size={22} color="success" />
            <Text variant="callout" color="success" weight="700">
              {onText}
            </Text>
          </View>
        ) : state === 'denied' ? (
          <Text variant="caption" color="textSecondary">
            {deniedText}
          </Text>
        ) : (
          <Button title={action} variant="tertiary" onPress={onPress} loading={state === 'asking'} fullWidth />
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  text: { flex: 1, gap: spacing.xxs },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 40 },
});
