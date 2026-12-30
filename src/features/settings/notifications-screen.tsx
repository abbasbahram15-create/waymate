import { useTranslation } from 'react-i18next';

import { SwitchRow, Text } from '@/components/ui';
import { useSettingsStore, type NotificationSettings } from '@/stores/settings-store';

import { Group, SettingsPage } from './settings-parts';

const ROWS = [
  { key: 'rideReminders', icon: { name: 'alarm' } },
  { key: 'chatMessages', icon: { name: 'chatbubble' } },
  { key: 'reportConfirmations', icon: { name: 'checkmark-circle' } },
] as const satisfies readonly { key: keyof NotificationSettings; icon: { name: string } }[];

export function NotificationsScreen() {
  const { t } = useTranslation('settings');
  const notifications = useSettingsStore((s) => s.notifications);
  const setNotifications = useSettingsStore((s) => s.setNotifications);
  return (
    <SettingsPage title={t('notifications.title')} testID="settings-notifications-screen">
      <Group>
        {ROWS.map((row) => (
          <SwitchRow
            key={row.key}
            icon={row.icon}
            title={t(`notifications.${row.key}.title`)}
            subtitle={t(`notifications.${row.key}.hint`)}
            value={notifications[row.key]}
            onValueChange={(value) => setNotifications({ [row.key]: value })}
            testID={`settings-${row.key}`}
          />
        ))}
      </Group>
      <Text variant="callout" color="textSecondary">
        {t('notifications.system')}
      </Text>
    </SettingsPage>
  );
}
