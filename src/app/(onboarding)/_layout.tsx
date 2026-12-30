/**
 * Onboarding steps: a stack without native headers (screens draw `ScreenHeader`). The first step
 * replaces the redirecting index without an animation; later steps slide in.
 */
import { Stack } from "expo-router";
import { useState } from "react";

import { useTheme } from "@/theme";

export default function OnboardingLayout() {
  const theme = useTheme();
  const [entered, setEntered] = useState(false);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.bg },
        animation: entered ? "default" : "none",
      }}
      screenListeners={({ route }) => ({
        focus: () => {
          if (route.name !== "index") setEntered(true);
        },
      })}
    />
  );
}
