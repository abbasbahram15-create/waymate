import { useTranslation } from 'react-i18next';

import { Text } from '@/components/ui';
import { useSettingsStore, type ThemePreference } from '@/stores/settings-store';

import { Group, RadioRow, SettingsPage } from './settings-parts';

const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function AppearanceScreen() {
  const { t } = useTranslation('settings');
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  return (
    <SettingsPage title={t('appearance.title')} testID="settings-appearance-screen">
      <Group>
        {THEMES.map((value) => (
          <RadioRow key={value} title={t(`appearance.${value}`)} selected={theme === value} onPress={() => setTheme(value)} testID={`settings-theme-${value}`} />
        ))}
      </Group>
      <Text variant="callout" color="textSecondary">
        {t('appearance.hint')}
      </Text>
    </SettingsPage>
  );
}
