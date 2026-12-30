/**
 * The search modal: recent and saved places, debounced results with distance, and "Choose on map".
 * With `?set=home|work` it saves the chosen place as Home or Work instead of starting a route.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { Children, isValidElement, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import {
  Banner,
  Card,
  Divider,
  EmptyState,
  ErrorState,
  IconButton,
  IconTile,
  ListItem,
  Screen,
  ScreenHeader,
  SectionHeader,
  SkeletonList,
  TextField,
  Icon,
  useToast,
} from '@/components/ui';
import { useCurrentPosition, useLocationTracking } from '@/services/location';
import { useMe, usePlaceSearch, useUpdateMe } from '@/services/queries';
import { SEARCH_MIN_CHARS } from '@/services/queries/use-places';
import type { Place } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';
import { spacing } from '@/theme/tokens';
import { distanceM } from '@/utils/geo';

import { ChooseOnMap } from './components/choose-on-map';
import { PlaceRow, placeName } from './components/place-row';
import { useNavigationStore } from './navigation-store';

type SaveKind = 'home' | 'work';

export function SearchScreen() {
  const { t } = useTranslation('drive');
  const toast = useToast();
  const params = useLocalSearchParams<{ set?: string }>();
  const saveKind: SaveKind | null = params.set === 'home' || params.set === 'work' ? params.set : null;

  useLocationTracking();
  const fix = useCurrentPosition();
  const language = useSettingsStore((s) => s.language) ?? 'en';
  const recents = useSettingsStore((s) => s.recentSearches);
  const me = useMe();
  const updateMe = useUpdateMe();

  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  const search = usePlaceSearch(query, { near: fix.coords });
  const searching = [...query.trim()].length >= SEARCH_MIN_CHARS;
  const hasLocation = fix.source !== 'default';

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const choose = (place: Place) => {
    if (saveKind) {
      const saved: Place = { ...place, kind: saveKind };
      updateMe.mutate(saveKind === 'home' ? { homePlace: saved } : { workPlace: saved }, {
        onSuccess: () => {
          toast.show({ message: saveKind === 'home' ? t('search.homeSaved') : t('search.workSaved'), tone: 'success' });
          close();
        },
        onError: () => toast.show({ message: t('search.savedFailed'), tone: 'danger' }),
      });
      return;
    }
    useSettingsStore.getState().addRecentSearch(place);
    useNavigationStore.getState().setDestination(place, fix.coords);
    if (router.canDismiss()) router.dismissTo('/');
    else router.replace('/');
  };

  if (picking) {
    return <ChooseOnMap initial={fix.coords} onSelect={choose} onBack={() => setPicking(false)} />;
  }

  const title = saveKind === 'home' ? t('search.setHomeTitle') : saveKind === 'work' ? t('search.setWorkTitle') : t('search.title');
  const header = <ScreenHeader title={title} back={close} />;

  return (
    <Screen header={header} keyboardAvoiding>
      <View style={styles.field}>
        <TextField
          label={t('search.fieldLabel')}
          value={query}
          onChangeText={setQuery}
          placeholder={t('search.fieldPlaceholder')}
          autoFocus
          returnKeyType="search"
          autoCorrect={false}
          leading={<Icon name="search" size={20} color="textTertiary" />}
          trailing={
            query ? <IconButton icon={{ name: 'close-circle' }} variant="plain" onPress={() => setQuery('')} accessibilityLabel={t('search.clearRecent')} /> : undefined
          }
          hint={saveKind ? (saveKind === 'home' ? t('search.setHomeHint') : t('search.setWorkHint')) : undefined}
          inputStyle={styles.input}
          testID="search-input"
        />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
        {searching ? (
          <>
            {search.data?.offline ? <Banner tone="warning" message={t('search.offline')} icon={{ name: 'cloud-offline' }} style={styles.banner} /> : null}
            {search.isLoading ? (
              <SkeletonList rows={5} />
            ) : search.isError ? (
              <ErrorState error={search.error} onRetry={() => void search.refetch()} />
            ) : search.data && search.data.places.length === 0 ? (
              <EmptyState
                illustration="search"
                title={t('search.emptyTitle')}
                message={t('search.emptyMessage')}
                action={{ label: t('search.chooseOnMap'), onPress: () => setPicking(true) }}
              />
            ) : (
              <>
                <SectionHeader title={t('search.results')} />
                <Group>
                  {(search.data?.places ?? []).map((place) => (
                    <PlaceRow
                      key={place.id}
                      place={place}
                      distanceM={hasLocation ? distanceM(fix.coords, place.location) : undefined}
                      onPress={() => choose(place)}
                      testID={`result-${place.id}`}
                    />
                  ))}
                </Group>
              </>
            )}
          </>
        ) : (
          <>
            <Group>
              <ListItem
                title={t('search.chooseOnMap')}
                subtitle={t('search.chooseOnMapHint')}
                leading={<IconTile icon={{ name: 'map' }} />}
                onPress={() => setPicking(true)}
                chevron
                testID="choose-on-map"
              />
            </Group>
            {saveKind ? null : (
              <>
                <SectionHeader title={t('search.saved')} />
                <Group>
                  <SavedRow kind="home" place={me.data?.homePlace} onChoose={choose} language={language} />
                  <SavedRow kind="work" place={me.data?.workPlace} onChoose={choose} language={language} />
                </Group>
              </>
            )}
            {recents.length > 0 ? (
              <>
                <SectionHeader
                  title={t('search.recent')}
                  action={{ label: t('search.clearRecent'), onPress: () => useSettingsStore.getState().clearRecentSearches() }}
                />
                <Group>
                {recents.map((place) => (
                  <PlaceRow
                    key={place.id}
                    place={{ ...place, kind: 'recent' }}
                    onPress={() => choose(place)}
                    trailing={
                      <IconButton
                        icon={{ name: 'close' }}
                        variant="plain"
                        onPress={() => useSettingsStore.getState().removeRecentSearch(place.id)}
                        accessibilityLabel={t('search.removeRecent', { name: placeName(place, language) })}
                      />
                    }
                    testID={`recent-${place.id}`}
                  />
                ))}
                </Group>
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/** A rounded card holding rows, with hairlines between them. */
function Group({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <Card padding="xxs">
      {rows.map((row, i) => (
        <View key={isValidElement(row) && row.key != null ? row.key : i}>
          {i > 0 ? <Divider /> : null}
          {row}
        </View>
      ))}
    </Card>
  );
}

function SavedRow({ kind, place, onChoose, language }: { kind: SaveKind; place?: Place; onChoose: (place: Place) => void; language: 'en' | 'ar' | 'ckb' }) {
  const { t } = useTranslation('drive');
  if (place) {
    return (
      <ListItem
        title={kind === 'home' ? t('search.kindHome') : t('search.kindWork')}
        subtitle={placeName(place, language)}
        leading={<IconTile icon={{ name: kind === 'home' ? 'home' : 'briefcase' }} tone="accent" />}
        onPress={() => onChoose(place)}
        testID={`saved-${kind}`}
      />
    );
  }
  return (
    <ListItem
      title={kind === 'home' ? t('search.setHome') : t('search.setWork')}
      leading={<IconTile icon={{ name: kind === 'home' ? 'home-outline' : 'briefcase-outline' }} tone="neutral" />}
      onPress={() => router.setParams({ set: kind })}
      chevron
      testID={`saved-${kind}-set`}
    />
  );
}

const styles = StyleSheet.create({
  field: { paddingBottom: spacing.xs },
  input: { outlineWidth: 0, outlineColor: 'transparent' },
  list: { gap: spacing.xs, paddingBottom: spacing.xxl },
  banner: { marginBottom: spacing.xs },
});
