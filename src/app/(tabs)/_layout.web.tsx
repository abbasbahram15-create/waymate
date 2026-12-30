/**
 * The four tabs on the web: a JavaScript tabs navigator with the Axiaway tab bar
 * (`WebTabBar`), since the platform tab bars exist on iOS and Android only.
 */
import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { useTranslation } from "react-i18next";

import { TAB_ITEMS } from "@/components/navigation/tab-items";
import { WebTabBar } from "@/components/navigation/web-tab-bar";
import { useTheme } from "@/theme";

function renderTabBar(props: BottomTabBarProps) {
  return <WebTabBar {...props} />;
}

export default function TabsLayout() {
  const theme = useTheme();
  const { t } = useTranslation("common");

  return (
    <Tabs
      tabBar={renderTabBar}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.colors.bg },
      }}
    >
      {TAB_ITEMS.map((item) => (
        <Tabs.Screen
          key={item.name}
          name={item.name}
          options={{ title: t(item.label) }}
        />
      ))}
    </Tabs>
  );
}
