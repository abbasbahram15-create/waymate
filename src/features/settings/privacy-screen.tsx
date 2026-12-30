import { useTranslation } from 'react-i18next';

import { Banner, SwitchRow } from '@/components/ui';
import { useSettingsStore, type Visibility } from '@/stores/settings-store';

import { Group, RadioRow, SettingsPage } from './settings-parts';

const VISIBILITIES: readonly Visibility[] = ['visible', 'anonymous', 'ghost'];

export function PrivacyScreen() {
  const { t } = useTranslation('settings');
  const privacy = useSettingsStore((s) => s.privacy);
  const setPrivacy = useSettingsStore((s) => s.setPrivacy);
  return (
    <SettingsPage title={t('privacy.title')} testID="settings-privacy-screen">
      <Group title={t('privacy.visibilityTitle')}>
        {VISIBILITIES.map((value) => (
          <RadioRow
            key={value}
            title={t(`privacy.${value}.title`)}
            subtitle={t(`privacy.${value}.hint`)}
            selected={privacy.visibility === value}
            onPress={() => setPrivacy({ visibility: value })}
            testID={`settings-visibility-${value}`}
          />
        ))}
      </Group>
      <Group>
        <SwitchRow
          icon={{ name: 'location' }}
          title={t('privacy.shareArea.title')}
          subtitle={t('privacy.shareArea.hint')}
          value={privacy.shareDriverArea}
          onValueChange={(shareDriverArea) => setPrivacy({ shareDriverArea })}
          testID="settings-share-area"
        />
      </Group>
      <Banner tone="success" icon={{ name: 'shield-checkmark' }} message={t('privacy.note')} />
    </SettingsPage>
  );
}
