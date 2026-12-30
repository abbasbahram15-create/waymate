/** Shared layout of the onboarding steps: back button, a title block, scrolling content and a sticky footer. */
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Screen, ScreenHeader, Text } from '@/components/ui';
import { layout, spacing } from '@/theme/tokens';

export interface OnboardingFrameProps {
  title?: string;
  subtitle?: string;
  /** Show a Back button (when there is a screen to go back to). */
  back?: boolean | (() => void);
  trailing?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  scroll?: boolean;
  testID?: string;
}

export function OnboardingFrame({ title, subtitle, back = false, trailing, footer, children, scroll = true, testID }: OnboardingFrameProps) {
  return (
    <Screen
      scroll={scroll}
      keyboardAvoiding
      header={<ScreenHeader back={back} trailing={trailing} />}
      footer={footer ? <View style={styles.footer}>{footer}</View> : undefined}
      contentContainerStyle={styles.content}
      testID={testID}
    >
      <View style={styles.inner}>
        {title ? (
          <View style={styles.titles}>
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
        {children}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: spacing.sm, paddingBottom: spacing.xl },
  inner: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center', gap: spacing.xl },
  titles: { gap: spacing.xs },
  footer: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center', gap: spacing.xs },
});
