import { router, useCanGoBack, useIsFocused } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { layout, spacing } from '@/theme/tokens';

import { IconButton } from './icon-button';
import { Text } from './text';

export interface ScreenHeaderProps {
  title?: string;
  subtitle?: string;
  /**
   * `true`: a Back button whenever there is a screen to go back to (none on the first screen of a flow,
   * e.g. an onboarding step reopened after a restart). A function: always a Back button, which calls it.
   */
  back?: boolean | (() => void);
  trailing?: ReactNode;
  /** A big title under the button row (top-level screens). */
  large?: boolean;
  /** No background (over a map or image). */
  transparent?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ScreenHeader(props: ScreenHeaderProps) {
  if (props.back === true) return <HistoryScreenHeader {...props} />;
  return <ScreenHeaderView {...props} onBack={typeof props.back === 'function' ? props.back : null} />;
}

/**
 * `back={true}`: follows the navigation history. `useCanGoBack` answers for the screen in front, so a
 * covered screen keeps the answer it had when it was last in front: swiping back to the first screen of
 * a flow shows it as it was, without a Back button flashing on during the swipe.
 */
function HistoryScreenHeader(props: ScreenHeaderProps) {
  const canGoBack = useCanGoBack();
  const focused = useIsFocused();
  const [hasBack, setHasBack] = useState(canGoBack);
  if (focused && hasBack !== canGoBack) setHasBack(canGoBack);
  return <ScreenHeaderView {...props} onBack={hasBack ? () => router.back() : null} />;
}

function ScreenHeaderView({
  title,
  subtitle,
  onBack,
  trailing,
  large = false,
  transparent = false,
  style,
}: Omit<ScreenHeaderProps, 'back'> & { onBack: (() => void) | null }) {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const backButton = onBack ? (
    <IconButton icon={{ name: 'chevron-back' }} variant="plain" flipInRTL onPress={onBack} accessibilityLabel={t('actions.back')} />
  ) : null;
  const background = transparent ? null : { backgroundColor: theme.colors.bg };

  if (large) {
    return (
      <View style={[styles.large, background, style]}>
        {(backButton || trailing) && (
          <View style={styles.bar}>
            {backButton ?? <View />}
            <View style={styles.trailing}>{trailing}</View>
          </View>
        )}
        {title ? (
          <View style={[styles.largeTitle, !(backButton || trailing) && styles.largeTitleAlone]}>
            <Text variant="title" accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? (
              <Text variant="body" color="textSecondary">
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.bar, background, style]}>
      {backButton}
      <View style={[styles.compactTitle, !backButton && styles.compactTitleAlone]}>
        {title ? (
          <Text variant="headline" numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        ) : null}
        {subtitle ? (
          <Text variant="caption" color="textSecondary" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing != null && <View style={styles.trailing}>{trailing}</View>}
    </View>
  );
}

const SIDE = layout.screenPadding - 12;

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: SIDE,
    gap: spacing.xxs,
  },
  compactTitle: { flex: 1, justifyContent: 'center' },
  compactTitleAlone: { paddingStart: layout.screenPadding - SIDE },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs },
  large: { paddingBottom: spacing.xs },
  largeTitle: { paddingHorizontal: layout.screenPadding, gap: spacing.xxs, paddingBottom: spacing.xs },
  largeTitleAlone: { paddingTop: spacing.md },
});
