/** "Choose on map": move the map under a fixed pin; the address is looked up for where the pin lands. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { AppMap, MapPin } from '@/components/map';
import { mapPinLayout } from '@/components/map/map-pin';
import { Button, FloatingPanel, IconButton, Skeleton, Text } from '@/components/ui';
import { DEFAULT_ZOOM } from '@/config/app';
import { useCurrentPosition } from '@/services/location';
import { useReverseGeocode } from '@/services/queries';
import type { LatLng, Place } from '@/services/types';
import { useSettingsStore } from '@/stores/settings-store';
import { useTheme } from '@/theme';
import { spacing } from '@/theme/tokens';

import { placeName } from './place-row';

export interface ChooseOnMapProps {
  initial: LatLng;
  onSelect: (place: Place) => void;
  onBack: () => void;
}

const PIN = mapPinLayout('lg', false, 0);

export function ChooseOnMap({ initial, onSelect, onBack }: ChooseOnMapProps) {
  const { t } = useTranslation('drive');
  const theme = useTheme();
  const fix = useCurrentPosition();
  const language = useSettingsStore((s) => s.language) ?? 'en';
  const [center, setCenter] = useState<LatLng>(initial);
  const [settled, setSettled] = useState(true);
  const reverse = useReverseGeocode(settled ? center : null);

  const place: Place = reverse.data
    ? { ...reverse.data, kind: 'pin' }
    : { id: `pin:${center.latitude.toFixed(5)},${center.longitude.toFixed(5)}`, name: t('search.droppedPin'), location: center, kind: 'pin' };
  const label = reverse.data ? placeName(reverse.data, language) : t('search.droppedPin');
  const finding = !settled || reverse.isFetching;

  return (
    <View style={styles.root} testID="choose-on-map">
      <AppMap
        initialCamera={{ center: initial, zoom: DEFAULT_ZOOM + 1 }}
        colorScheme={theme.scheme}
        style={StyleSheet.absoluteFill}
        userLocation={{ coordinate: fix.coords }}
        pitchEnabled={false}
        rotateEnabled={false}
        onUserGesture={() => setSettled(false)}
        onCameraIdle={(camera) => {
          setCenter(camera.center);
          setSettled(true);
        }}
      />
      {/* The pin's tip sits on the map centre: the box is lifted by half its height. */}
      <View style={styles.pinLayer} pointerEvents="none" accessible accessibilityLabel={t('pin.pinLabel')}>
        <View style={{ height: PIN.height, transform: [{ translateY: -PIN.height / 2 }] }}>
          <MapPin icon={{ name: 'flag' }} color={theme.colors.primary} size="lg" minTouchSize={0} />
        </View>
      </View>
      <View style={styles.back}>
        <IconButton icon={{ name: 'arrow-back' }} flipInRTL variant="floating" onPress={onBack} accessibilityLabel={t('pin.cancel')} />
      </View>
      <FloatingPanel position="bottom" style={styles.panel}>
        <Text variant="callout" color="textSecondary">
          {t('pin.hint')}
        </Text>
        {finding ? (
          <Skeleton height={24} width="70%" />
        ) : (
          <Text variant="headline" numberOfLines={2} testID="pin-label">
            {label}
          </Text>
        )}
        <Button title={t('pin.select')} onPress={() => onSelect(place)} size="lg" fullWidth disabled={!settled} testID="pin-select" />
      </FloatingPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  pinLayer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', top: spacing.sm, start: spacing.sm },
  panel: { gap: spacing.xs },
});
