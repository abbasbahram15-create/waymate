/**
 * Everything the screens rely on, mounted once by the root layout:
 * gestures → safe areas → data cache → theme (also keeps i18next, `<html dir lang>` and the native
 * direction in step with the stored language) → navigation colours, status bar → toasts → dialogs,
 * plus the realtime sync that keeps cached data fresh.
 */
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider, type Theme as NavigationTheme } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { use, useEffect, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaInsetsContext, SafeAreaProvider } from 'react-native-safe-area-context';

import { DialogProvider, ToastProvider } from '@/components/ui';
import { useLocationSharing } from '@/services/location/share-location';
import { usePrivacySync } from '@/services/privacy/sync-privacy';
import { useRealtimeSync } from '@/services/queries';
import { queryClient } from '@/services/query-client';
import { persistOptions } from '@/services/query-persist';
import { ThemeProvider, useTheme, type Theme } from '@/theme';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaRoot>
        <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
          <ThemeProvider>
            <NavigationChrome>
              <ToastProvider>
                <DialogProvider>
                  <RealtimeSync />
                  <LocationSharing />
                  <PrivacySync />
                  {children}
                </DialogProvider>
              </ToastProvider>
            </NavigationChrome>
          </ThemeProvider>
        </PersistQueryClientProvider>
      </SafeAreaRoot>
    </GestureHandlerRootView>
  );
}

/** Expo Router already provides safe areas (zero insets on web); add a provider only when used elsewhere. */
function SafeAreaRoot({ children }: { children: ReactNode }) {
  const insets = use(SafeAreaInsetsContext);
  return insets ? children : <SafeAreaProvider>{children}</SafeAreaProvider>;
}

/** React Navigation colours, status bar icons and the root background follow the app theme. */
function NavigationChrome({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const background = theme.colors.bg;
  useEffect(() => {
    // The colour behind screens during transitions, keyboard animations and iOS sheet stacking.
    void SystemUI.setBackgroundColorAsync(background);
  }, [background]);

  return (
    <NavigationThemeProvider value={navigationTheme(theme)}>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      {children}
    </NavigationThemeProvider>
  );
}

function navigationTheme(theme: Theme): NavigationTheme {
  const base = theme.scheme === 'dark' ? DarkTheme : DefaultTheme;
  // Each weight is its own font face, so the face carries the weight.
  const face = (weight: '400' | '500' | '700' | '800') => ({ fontFamily: theme.fontFamily(weight), fontWeight: 'normal' as const });
  return {
    ...base,
    dark: theme.scheme === 'dark',
    colors: {
      primary: theme.colors.primary,
      background: theme.colors.bg,
      card: theme.colors.surface,
      text: theme.colors.text,
      border: theme.colors.border,
      notification: theme.colors.danger,
    },
    fonts: { regular: face('400'), medium: face('500'), bold: face('700'), heavy: face('800') },
  };
}

/** Subscribes to realtime events and patches the query cache (a no-op until the data layer lands). */
function RealtimeSync() {
  useRealtimeSync();
  return null;
}

/** Shares my approximate position while signed in (not in ghost mode). */
function LocationSharing() {
  useLocationSharing();
  return null;
}

/** Sends my privacy choices to the server (src/services/privacy/sync-privacy.ts). */
function PrivacySync() {
  usePrivacySync();
  return null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
