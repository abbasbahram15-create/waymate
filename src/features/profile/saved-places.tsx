/** Home and Work: two rows that open a search sheet (curated places work offline). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, IconTile, ListItem, Sheet, Skeleton, Text, TextField, useToast } from '@/components/ui';
import { useAppLanguage } from '@/i18n/use-app-language';
import { useCurrentPosition } from '@/services/location';
import { isServiceError } from '@/services/contracts';
import { useMe, usePlaceSearch, useUpdateMe } from '@/services/queries';
import type { LanguageCode, Place } from '@/services/types';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { noWebOutline } from '../onboarding/web-style';
import { Group } from '../settings/settings-parts';

type Slot = 'home' | 'work';

export function placeLabel(place: Place, language: LanguageCode): string {
  return place.nameLocalized?.[language] ?? place.name;
}

export function SavedPlaces({ titled = false }: { titled?: boolean }) {
  const { t } = useTranslation('profile');
  const { t: te } = useTranslation('errors');
  const { language } = useAppLanguage();
  const toast = useToast();
  const me = useMe();
  const update = useUpdateMe();
  const [slot, setSlot] = useState<Slot | null>(null);

  const places: Record<Slot, Place | undefined> = { home: me.data?.homePlace, work: me.data?.workPlace };

  const save = async (which: Slot, place: Place | null) => {
    try {
      await update.mutateAsync(which === 'home' ? { homePlace: place } : { workPlace: place });
      haptic('success');
      toast.show({ message: place ? t('places.saved') : t('places.removed'), tone: 'success' });
    } catch (e) {
      haptic('error');
      toast.show({ message: isServiceError(e) ? te(e.code) : t('places.failed'), tone: 'danger' });
    }
  };

  if (me.isPending) {
    return (
      <View style={styles.skeleton}>
        <Skeleton height={56} />
        <Skeleton height={56} />
      </View>
    );
  }

  return (
    <>
      <Group title={titled ? t('places.title') : undefined}>
        {(['home', 'work'] as const).map((which) => {
          const place = places[which];
          return (
            <ListItem
              key={which}
              title={t(`places.${which}`)}
              subtitle={place ? placeLabel(place, language) : t('places.empty')}
              leading={<IconTile icon={{ name: which === 'home' ? 'home' : 'briefcase' }} tone={place ? 'primary' : 'neutral'} />}
              trailing={
                place ? (
                  <Button
                    title={t('places.remove')}
                    variant="ghost"
                    size="sm"
                    onPress={() => void save(which, null)}
                    testID={`places-remove-${which}`}
                  />
                ) : undefined
              }
              chevron={!place}
              onPress={() => setSlot(which)}
              accessibilityHint={place ? t('places.change') : undefined}
              testID={`places-${which}`}
            />
          );
        })}
      </Group>
      <PlaceSearchSheet
        slot={slot}
        onClose={() => setSlot(null)}
        onPick={(place) => {
          const which = slot;
          setSlot(null);
          if (which) void save(which, place);
        }}
      />
    </>
  );
}

function PlaceSearchSheet({ slot, onClose, onPick }: { slot: Slot | null; onClose(): void; onPick(place: Place): void }) {
  const { t } = useTranslation('profile');
  const { language } = useAppLanguage();
  const fix = useCurrentPosition();
  const [query, setQuery] = useState('');
  const search = usePlaceSearch(query, { near: fix.coords, limit: 8 });
  const label = t(`places.${slot ?? 'home'}`);
  const results = search.data?.places ?? [];
  const searching = query.trim().length >= 2;

  return (
    <Sheet visible={slot !== null} onClose={onClose} onDismissed={() => setQuery('')} title={t('places.searchTitle', { label })} snap="full">
      <View style={styles.sheet}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder={t('places.searchPlaceholder')}
          autoFocus
          returnKeyType="search"
          inputStyle={noWebOutline}
          testID="places-search"
        />
        {search.data?.offline ? (
          <Text variant="caption" color="textSecondary">
            {t('places.offline')}
          </Text>
        ) : null}
        {!searching ? (
          <Text variant="callout" color="textSecondary">
            {t('places.hint')}
          </Text>
        ) : search.isPending ? (
          <>
            <Skeleton height={56} />
            <Skeleton height={56} />
          </>
        ) : results.length === 0 ? (
          <Text variant="callout" color="textSecondary">
            {t('places.noResults')}
          </Text>
        ) : (
          results.map((place) => (
            <ListItem
              key={place.id}
              title={placeLabel(place, language)}
              subtitle={place.address ?? place.city}
              leading={<IconTile icon={{ name: 'location' }} tone="neutral" />}
              onPress={() => onPick(place)}
              testID={`places-result-${place.id}`}
            />
          ))
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  skeleton: { gap: spacing.xs },
  sheet: { gap: spacing.sm, paddingBottom: spacing.xl, minHeight: 360 },
});
