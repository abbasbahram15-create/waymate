import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet } from 'react-native';

import { Chip } from '@/components/ui';
import type { Place } from '@/services/types';
import { spacing } from '@/theme/tokens';

export interface QuickPlaceChipsProps {
  home?: Place | null;
  work?: Place | null;
  /** A saved place was tapped: preview the route to it. */
  onPick: (place: Place) => void;
  /** An empty chip was tapped: open search to set it. */
  onSet: (kind: 'home' | 'work') => void;
}

/** Home and Work shortcuts under the search bar. Empty ones open search to be set. */
export function QuickPlaceChips({ home, work, onPick, onSet }: QuickPlaceChipsProps) {
  const { t } = useTranslation('drive');
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} keyboardShouldPersistTaps="handled">
      <Chip
        label={home ? t('search.home') : t('search.setHome')}
        icon={{ name: home ? 'home' : 'home-outline' }}
        onPress={() => (home ? onPick(home) : onSet('home'))}
        testID="chip-home"
      />
      <Chip
        label={work ? t('search.work') : t('search.setWork')}
        icon={{ name: work ? 'briefcase' : 'briefcase-outline' }}
        onPress={() => (work ? onPick(work) : onSet('work'))}
        testID="chip-work"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.xs, paddingVertical: spacing.xxs, paddingHorizontal: spacing.xxs },
});
