import { useTranslation } from 'react-i18next';

import { SavedPlaces } from '../profile/saved-places';
import { SettingsPage } from './settings-parts';

export function PlacesScreen() {
  const { t } = useTranslation('profile');
  return (
    <SettingsPage title={t('places.title')} testID="settings-places-screen">
      <SavedPlaces />
    </SettingsPage>
  );
}
