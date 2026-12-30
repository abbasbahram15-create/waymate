import { router, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { IconTile, ListItem, Text, type IconSpec } from '@/components/ui';
import { LANGUAGE_NATIVE_NAMES } from '@/config/app';
import { useAppLanguage } from '@/i18n/use-app-language';
import { useSettingsStore } from '@/stores/settings-store';

import { Group, SettingsPage } from './settings-parts';

interface Row {
  key: string;
  href: Href;
  icon: IconSpec;
  title: string;
  value?: string;
}

export function SettingsScreen() {
  const { t } = useTranslation('settings');
  const { t: tc } = useTranslation('common');
  const { language } = useAppLanguage();
  const theme = useSettingsStore((s) => s.theme);
  const visibility = useSettingsStore((s) => s.privacy.visibility);

  const preferences: Row[] = [
    { key: 'language', href: '/settings/language', icon: { name: 'language' }, title: tc('screens.settingsLanguage'), value: LANGUAGE_NATIVE_NAMES[language] },
    { key: 'appearance', href: '/settings/appearance', icon: { name: 'contrast' }, title: tc('screens.settingsAppearance'), value: t(`appearance.${theme}`) },
    { key: 'guidance', href: '/settings/guidance', icon: { name: 'navigate' }, title: tc('screens.settingsGuidance') },
    { key: 'notifications', href: '/settings/notifications', icon: { name: 'notifications' }, title: tc('screens.settingsNotifications') },
  ];
  const privacy: Row[] = [
    { key: 'privacy', href: '/settings/privacy', icon: { name: 'lock-closed' }, title: tc('screens.settingsPrivacy'), value: t(`privacy.${visibility}.title`) },
    { key: 'places', href: '/settings/places', icon: { name: 'bookmark' }, title: tc('screens.settingsPlaces') },
    { key: 'blocked', href: '/settings/blocked', icon: { name: 'ban' }, title: tc('screens.settingsBlocked') },
    { key: 'account', href: '/settings/account', icon: { name: 'person-circle' }, title: tc('screens.settingsAccount') },
  ];
  const app: Row[] = [{ key: 'about', href: '/settings/about', icon: { name: 'information-circle' }, title: tc('screens.settingsAbout') }];

  const render = (rows: Row[]) =>
    rows.map((row) => (
      <ListItem
        key={row.key}
        title={row.title}
        leading={<IconTile icon={row.icon} />}
        trailing={row.value ? <ValueText value={row.value} /> : undefined}
        chevron
        onPress={() => router.push(row.href)}
        testID={`settings-${row.key}`}
      />
    ));

  return (
    <SettingsPage title={tc('screens.settings')} testID="settings-screen">
      <Group title={t('groups.preferences')}>{render(preferences)}</Group>
      <Group title={t('groups.privacyAccount')}>{render(privacy)}</Group>
      <Group title={t('groups.app')}>{render(app)}</Group>
    </SettingsPage>
  );
}

function ValueText({ value }: { value: string }) {
  return (
    <Text variant="callout" color="textSecondary" numberOfLines={1}>
      {value}
    </Text>
  );
}
