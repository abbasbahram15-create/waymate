import type { ReactElement, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';
import { layout, spacing } from '@/theme/tokens';

export interface ScreenProps {
  children?: ReactNode;
  /** Content scrolls (default false: a fixed screen you lay out yourself). */
  scroll?: boolean;
  /** Side padding of 20 (default true). */
  padded?: boolean;
  /** Safe-area edges to respect (default top and bottom; the app is portrait-only). Tab screens pass `['top']`. */
  edges?: Edge[];
  /** Lift the content and footer above the keyboard. */
  keyboardAvoiding?: boolean;
  /** Sticky bottom area (primary action), kept above the home indicator. */
  footer?: ReactNode;
  refreshControl?: ReactElement<RefreshControlProps>;
  /** Fixed area above the content (usually a `ScreenHeader`); it does not scroll. */
  header?: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const DEFAULT_EDGES: Edge[] = ['top', 'bottom'];

/** The base of every screen: background, safe areas, optional scroll, sticky footer, keyboard. */
export function Screen({
  children,
  scroll = false,
  padded = true,
  edges = DEFAULT_EDGES,
  keyboardAvoiding = false,
  footer,
  refreshControl,
  header,
  contentContainerStyle,
  style,
  testID,
}: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const top = edges.includes('top') ? insets.top : 0;
  const bottom = edges.includes('bottom') ? insets.bottom : 0;
  const side = padded ? { paddingHorizontal: layout.screenPadding } : null;

  return (
    <View style={[styles.fill, { backgroundColor: theme.colors.bg, paddingTop: top }, style]} testID={testID}>
      <KeyboardAvoidingView behavior="padding" enabled={keyboardAvoiding && Platform.OS !== 'web'} style={styles.fill}>
        {header}
        {scroll ? (
          <ScrollView
            style={styles.fill}
            contentContainerStyle={[
              styles.scrollContent,
              side,
              { paddingBottom: footer ? spacing.lg : bottom + spacing.lg },
              contentContainerStyle,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            refreshControl={refreshControl}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.fill, styles.fixedContent, side, !footer && { paddingBottom: bottom }, contentContainerStyle]}>{children}</View>
        )}
        {footer != null && (
          <View style={[styles.footer, side, { paddingBottom: Math.max(bottom, spacing.md), backgroundColor: theme.colors.bg }]}>
            <View style={styles.footerInner}>{footer}</View>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
    paddingTop: spacing.xs,
  },
  fixedContent: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center' },
  footer: { paddingTop: spacing.sm },
  footerInner: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center', gap: spacing.xs },
});
