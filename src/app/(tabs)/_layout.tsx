/**
 * The four tabs on iOS and Android: the platform tab bar (Liquid Glass on iOS 26, Material 3 on
 * Android) with Ionicons, outlined when idle and filled when selected. Inbox shows the unread count.
 * The web build uses `_layout.web.tsx`.
 *
 * On iOS the tab screens extend under the bar: the first scroll view gets automatic insets, fixed
 * bottom content must clear the bar itself. On Android the screen ends above the bar.
 */
import Ionicons from "@expo/vector-icons/Ionicons";
import { NativeTabs } from "expo-router/native-tabs";
import { useTranslation } from "react-i18next";

import { TAB_ITEMS } from "@/components/navigation/tab-items";
import { toneColors } from "@/components/ui";
import { useFormat } from "@/i18n/format";
import { useUnreadCount } from "@/services/queries";
import { useTheme } from "@/theme";

const LABEL_SIZE = 12;

export default function TabsLayout() {
  const theme = useTheme();
  const { colors } = theme;
  const { t } = useTranslation("common");
  const f = useFormat();
  const unread = useUnreadCount();
  const badge = toneColors(theme, "danger");
  const labelFont = {
    fontFamily: theme.fontFamily("600"),
    fontSize: LABEL_SIZE,
  };

  return (
    <NativeTabs
      tintColor={colors.primary}
      iconColor={{ default: colors.textSecondary, selected: colors.primary }}
      labelStyle={{
        default: { ...labelFont, color: colors.textSecondary },
        selected: { ...labelFont, color: colors.primary },
      }}
      backgroundColor={colors.surface}
      badgeBackgroundColor={badge.solid}
      badgeTextColor={badge.onSolid}
      indicatorColor={colors.primarySoft}
      rippleColor={colors.primarySoft}
      labelVisibilityMode="labeled"
      // iOS 18 and older: keep the bar opaque over the map instead of clearing it at the scroll edge.
      disableTransparentOnScrollEdge
    >
      {TAB_ITEMS.map((item) => {
        const label = t(item.label);
        const count = item.unreadBadge ? unread : 0;
        return (
          <NativeTabs.Trigger
            key={item.name}
            name={item.name}
            testID={`tab-${item.name}`}
            accessibilityLabel={
              count > 0
                ? t("tabs.unreadLabel", { label, value: f.number(count) })
                : undefined
            }
          >
            <NativeTabs.Trigger.Icon
              src={{
                default: (
                  <NativeTabs.Trigger.VectorIcon
                    family={Ionicons}
                    name={item.icon}
                  />
                ),
                selected: (
                  <NativeTabs.Trigger.VectorIcon
                    family={Ionicons}
                    name={item.selectedIcon}
                  />
                ),
              }}
            />
            <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
            {/* A Badge with text always shows (`hidden` only applies to a dot), so it is left out at zero. */}
            {count > 0 ? (
              <NativeTabs.Trigger.Badge>
                {count > 99 ? `${f.number(99)}+` : f.number(count)}
              </NativeTabs.Trigger.Badge>
            ) : null}
          </NativeTabs.Trigger>
        );
      })}
    </NativeTabs>
  );
}
