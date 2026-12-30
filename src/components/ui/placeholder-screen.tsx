import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { Edge } from 'react-native-safe-area-context';

import { Illustration, type IllustrationName } from '@/components/illustrations/illustration';
import { spacing } from '@/theme/tokens';

import { Screen } from './screen';
import { ScreenHeader } from './screen-header';
import { Text } from './text';

export interface PlaceholderScreenProps {
  title: string;
  /**
   * `stack` (default): back button and a compact title, for pushed screens and modals.
   * `root`: a large title without back, for tabs and the first onboarding screen.
   */
  variant?: 'stack' | 'root';
  /** Default `trips`. */
  illustration?: IllustrationName;
  /** Safe-area edges (default top and bottom; tab screens pass `['top']`). */
  edges?: Edge[];
}

/** Stand-in for routes whose feature is still being built: a header, a calm illustration, one line. */
export function PlaceholderScreen({ title, variant = 'stack', illustration = 'trips', edges }: PlaceholderScreenProps) {
  const { t } = useTranslation('common');
  const root = variant === 'root';
  return (
    <Screen edges={edges} header={<ScreenHeader title={title} back={!root} large={root} />}>
      <View style={styles.body}>
        <Illustration name={illustration} size={160} />
        <Text variant="body" color="textSecondary" align="center">
          {t('states.comingSoon')}
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingBottom: spacing.huge },
});
