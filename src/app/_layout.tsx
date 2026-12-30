/**
 * The root of the app: fonts, start-up (settings, session, demo data), the layout direction, providers
 * and the root stack with its guards (`RootStack`).
 *
 * - The splash stays up until the fonts are loaded, the start-up is done, the session is known and the
 *   layout runs in the stored language's direction (a native reload may be on its way to fix it).
 * - The splash never stays longer than SPLASH_TIMEOUT_MS. If the start-up is still running then, a
 *   neutral launch screen replaces it: the guards only decide between onboarding and the app once the
 *   session is known, so a returning user never sees an onboarding step on a slow start.
 */
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";

import { RouteError } from "@/components/navigation/route-error";
import {
  LaunchScreen,
  useTimeout,
} from "@/components/navigation/launch-screen";
import { useOnboardingDecided } from "@/components/navigation/onboarding";
import {
  ROOT_STACK_SETTINGS,
  RootStack,
} from "@/components/navigation/root-stack";
import { ICON_FONTS } from "@/components/ui";
import { useLaunchDirection } from "@/i18n/use-app-language";
import { AppProviders } from "@/providers/app-providers";
import { useAppBootstrap } from "@/services/bootstrap";
import { useNotificationTapRouting } from "@/services/notifications";
import { FONT_ASSETS } from "@/theme/fonts";

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 250, fade: true });

/** A render error shows a calm retry screen instead of a blank one. */
export const ErrorBoundary = RouteError;

export const unstable_settings = ROOT_STACK_SETTINGS;

const FONTS = { ...FONT_ASSETS, ...ICON_FONTS };
const SPLASH_TIMEOUT_MS = 8000;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONTS);
  const { ready } = useAppBootstrap();
  const directionSettled = useLaunchDirection(ready);
  const decided = useOnboardingDecided();
  const timedOut = useTimeout(SPLASH_TIMEOUT_MS);
  // A font that fails to load falls back to the system font rather than blocking the app.
  const fontsDone = fontsLoaded || fontError != null;
  const started = ready && decided && directionSettled;
  const hideSplash = (fontsDone && started) || timedOut;

  useNotificationTapRouting(hideSplash && started);

  useEffect(() => {
    if (hideSplash) SplashScreen.hide();
  }, [hideSplash]);

  if (!hideSplash) return null;
  return (
    <AppProviders>{started ? <RootStack /> : <LaunchScreen />}</AppProviders>
  );
}
