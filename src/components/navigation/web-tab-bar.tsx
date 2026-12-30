/**
 * The tab bar of the web build (iOS and Android use the platform tab bar, see `(tabs)/_layout.tsx`).
 * Labels always show; the selected tab gets a lapis icon on a soft pill; Inbox carries the unread
 * count. Presses go through the navigator's `tabPress` event, like the native bar, so a screen can
 * react to a second tap on its own tab.
 */
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Badge, Icon, PressableScale, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useUnreadCount } from '@/services/queries';
import { useTheme } from '@/theme';
import { layout, radius, spacing } from '@/theme/tokens';

import { TAB_ITEMS } from './tab-items';

export function WebTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const f = useFormat();
  const unread = useUnreadCount();

  return (
    <View
      accessibilityRole="tablist"
      testID="web-tab-bar"
      style={[
        styles.bar,
        {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          paddingBottom: Math.max(insets.bottom, spacing.xs),
        },
      ]}
    >
      <View style={styles.row}>
        {state.routes.map((route, index) => {
          const item = TAB_ITEMS.find((candidate) => candidate.name === route.name);
          if (!item) return null;
          const focused = state.index === index;
          const label = t(item.label);
          const count = item.unreadBadge ? unread : 0;
          const accessibilityLabel = count > 0 ? t('tabs.unreadLabel', { label, value: f.number(count) }) : label;

          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };
          const onLongPress = () => {
            emitter.emit({ type: 'tabLongPress', target: route.key });
          };

          return (
            <PressableScale
              key={route.key}
              accessibilityRole="tab"
              // aria-* rather than accessibilityState: react-native-web 0.21 only maps the aria props.
              aria-selected={focused}
              accessibilityLabel={accessibilityLabel}
              onPress={onPress}
              onLongPress={onLongPress}
              haptic="selection"
              style={styles.item}
              testID={`tab-${route.name}`}
            >
              <View style={[styles.indicator, focused && { backgroundColor: theme.colors.primarySoft }]}>
                <Icon name={focused ? item.selectedIcon : item.icon} size={24} color={focused ? 'primary' : 'textSecondary'} />
                {count > 0 ? <Badge label={count} style={styles.badge} /> : null}
              </View>
              <Text
                variant="caption"
                weight={focused ? '700' : '500'}
                color={focused ? 'text' : 'textSecondary'}
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
              >
                {label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const INDICATOR_WIDTH = 64;

const styles = StyleSheet.create({
  bar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: layout.maxContentWidth,
    alignSelf: 'center',
  },
  item: {
    flex: 1,
    minHeight: layout.navTouch,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
    paddingHorizontal: spacing.xxs,
  },
  indicator: {
    width: INDICATOR_WIDTH,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -spacing.xxs,
    end: spacing.xs,
  },
});
