import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { IconTile, ListItem, Text, type IconSpec } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { LanguageCode, Place } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';

function iconFor(place: Place): IconSpec {
  if (place.kind === 'home') return { name: 'home' };
  if (place.kind === 'work') return { name: 'briefcase' };
  if (place.kind === 'pin') return { name: 'pin' };
  if (place.kind === 'recent') return { name: 'time' };
  switch (place.category) {
    case 'airport':
      return { name: 'airplane' };
    case 'hospital':
      return { name: 'medkit' };
    case 'university':
    case 'school':
      return { name: 'school' };
    case 'mall':
    case 'shop':
      return { name: 'bag-handle' };
    case 'mosque':
    case 'shrine':
      return { name: 'business' };
    default:
      return { name: 'location' };
  }
}

/** The place's name in the app language when it has one. */
export function placeName(place: Place, language: LanguageCode): string {
  return place.nameLocalized?.[language] ?? place.name;
}

export interface PlaceRowProps {
  place: Place;
  /** Metres from the user, shown at the end. */
  distanceM?: number;
  onPress: () => void;
  trailing?: ReactNode;
  testID?: string;
}

export function PlaceRow({ place, distanceM, onPress, trailing, testID }: PlaceRowProps) {
  const f = useFormat();
  const { t } = useTranslation('drive');
  const language = useSettingsStore((s) => s.language) ?? 'en';
  const name = place.kind === 'pin' && !place.name ? t('search.droppedPin') : placeName(place, language);
  return (
    <ListItem
      title={name}
      subtitle={place.address ?? place.city}
      leading={<IconTile icon={iconFor(place)} tone={place.kind === 'home' || place.kind === 'work' ? 'accent' : 'primary'} />}
      trailing={
        trailing ??
        (distanceM != null ? (
          <Text variant="caption" color="textSecondary" tabular>
            {f.distance(distanceM)}
          </Text>
        ) : undefined)
      }
      onPress={onPress}
      testID={testID}
    />
  );
}
