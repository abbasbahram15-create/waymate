import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/ui';
import { spacing } from '@/theme/tokens';

export interface MapControlsProps {
  onLayers: () => void;
  onRecenter: () => void;
  /** The map follows my position (the recenter button is lit). */
  following: boolean;
}

/** Round floating buttons on the map: layers and recenter. */
export function MapControls({ onLayers, onRecenter, following }: MapControlsProps) {
  const { t } = useTranslation('drive');
  return (
    <View style={styles.column}>
      <IconButton icon={{ name: 'layers-outline' }} variant="floating" onPress={onLayers} accessibilityLabel={t('map.layers')} testID="map-layers" />
      <IconButton
        icon={{ name: following ? 'locate' : 'locate-outline' }}
        variant="floating"
        onPress={onRecenter}
        selected={following}
        accessibilityLabel={t('map.recenter')}
        testID="map-recenter"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: spacing.xs },
});
