import { useTranslation } from 'react-i18next';

import { Banner, SwitchRow } from '@/components/ui';
import { useSettingsStore, type MapSettings } from '@/stores/settings-store';

import { Group, SettingsPage } from './settings-parts';

const ROWS = [
  { key: 'showTraffic', icon: { name: 'speedometer' } },
  { key: 'showReports', icon: { name: 'alert-circle' } },
  { key: 'showNearby', icon: { name: 'car' } },
  { key: 'vibrate', icon: { name: 'phone-portrait' }, setting: 'vibrateBeforeTurns' },
  { key: 'keepOn', icon: { name: 'sunny' }, setting: 'keepScreenOn' },
] as const;

export function GuidanceScreen() {
  const { t } = useTranslation('settings');
  const map = useSettingsStore((s) => s.map);
  const setMap = useSettingsStore((s) => s.setMap);
  return (
    <SettingsPage title={t('guidance.title')} testID="settings-guidance-screen">
      <Group>
        {ROWS.map((row) => {
          const setting: keyof MapSettings = 'setting' in row ? row.setting : row.key;
          return (
            <SwitchRow
              key={row.key}
              icon={row.icon}
              title={t(`guidance.${row.key}.title`)}
              subtitle={t(`guidance.${row.key}.hint`)}
              value={map[setting]}
              onValueChange={(value) => setMap({ [setting]: value })}
              testID={`settings-${row.key}`}
            />
          );
        })}
      </Group>
      <Banner tone="primary" icon={{ name: 'volume-mute' }} message={t('guidance.silent')} />
    </SettingsPage>
  );
}
