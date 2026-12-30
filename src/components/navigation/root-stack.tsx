/**
 * The root navigator: every route of docs/ARCHITECTURE.md §2, how it is presented, and who may open it.
 *
 * - `(onboarding)` is open while onboarding is unfinished (no language yet, welcome not seen, signed
 *   out, no name, permissions not seen). `(tabs)` and every stacked route are open afterwards. When a
 *   guard closes a route, even on a live screen (sign-out, last onboarding step done), the router
 *   falls back to the other group (`redirectTo` names it: since expo-router 58.1 a blocked route is no
 *   longer declared, and without `redirectTo` a navigation to it is dropped); `(onboarding)/index` then
 *   opens the current step.
 * - Every route file must be declared here: an undeclared route is outside the guards
 *   (`root-stack.test.tsx` compares this table with `src/app`).
 * - `dev/*` pages exist in demo builds only.
 * - No native headers: screens draw the UI kit `ScreenHeader`.
 * - Sheets (iOS modals, form sheets) do not reach the status bar, so their screens see no top inset.
 * - iOS modal screens host their own dialogs (see `screenLayout`).
 */
import { Stack } from 'expo-router';
import type { NativeStackNavigationOptions } from 'expo-router/native-stack';
import { useState, type ReactElement, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DialogProvider } from '@/components/ui';
import { IS_DEMO } from '@/config/app';
import { useTheme } from '@/theme';
import { radius } from '@/theme/tokens';

import { useOnboardingStep } from './onboarding';

export { TAB_ROUTES, type TabRoute } from './tab-items';

/** Routes of the `(onboarding)` group besides its redirecting index. */
export const ONBOARDING_ROUTES = ['language', 'welcome', 'phone', 'verify', 'profile-setup', 'permissions'] as const;

/** Demo-only tools. */
export const DEV_ROUTES = ['dev/kit', 'dev/map'] as const;

/** `push` slides in from the side; the others are the native modal styles (full pages on web). */
export type RoutePresentation = 'push' | 'modal' | 'fullScreenModal' | 'formSheet';

export interface AppRoute {
  /** Route name: the file path under `src/app` without the extension. */
  name: string;
  presentation: RoutePresentation;
}

/** Stacked routes for signed-in users who finished onboarding. */
export const APP_ROUTES: readonly AppRoute[] = [
  { name: 'search', presentation: 'modal' },
  { name: 'navigate', presentation: 'fullScreenModal' },
  { name: 'drivers/[id]', presentation: 'push' },
  { name: 'trips/[id]', presentation: 'push' },
  { name: 'bookings/[id]', presentation: 'push' },
  { name: 'book/[tripId]', presentation: 'modal' },
  { name: 'driver/setup', presentation: 'modal' },
  { name: 'driver/post-trip', presentation: 'modal' },
  { name: 'driver/trips/[id]', presentation: 'push' },
  { name: 'chat/[threadId]', presentation: 'push' },
  { name: 'settings/index', presentation: 'push' },
  { name: 'settings/language', presentation: 'push' },
  { name: 'settings/appearance', presentation: 'push' },
  { name: 'settings/guidance', presentation: 'push' },
  { name: 'settings/privacy', presentation: 'push' },
  { name: 'settings/notifications', presentation: 'push' },
  { name: 'settings/places', presentation: 'push' },
  { name: 'settings/blocked', presentation: 'push' },
  { name: 'settings/account', presentation: 'push' },
  { name: 'settings/about', presentation: 'push' },
  { name: 'safety/index', presentation: 'push' },
  { name: 'safety/contacts', presentation: 'push' },
  { name: 'report-user', presentation: 'formSheet' },
];

/**
 * `unstable_settings` of the root layout. The tabs sit under a deep-linked screen (a notification
 * opening a chat, a shared `/search`), so Back returns into the app. Ignored while `(tabs)` is guarded.
 */
export const ROOT_STACK_SETTINGS = { anchor: '(tabs)' };

const PRESENTATION_OPTIONS: Record<RoutePresentation, NativeStackNavigationOptions> = {
  push: { presentation: 'card' },
  modal: { presentation: 'modal', animation: Platform.OS === 'android' ? 'slide_from_bottom' : 'default' },
  // Turn-by-turn guidance: no swipe-to-dismiss while driving; it ends with the End button.
  fullScreenModal: { presentation: 'fullScreenModal', gestureEnabled: false, animation: 'fade' },
  formSheet: {
    presentation: 'formSheet',
    sheetAllowedDetents: [0.75, 1],
    sheetGrabberVisible: true,
    sheetCornerRadius: radius.xl,
  },
};

/** Switching between onboarding and the app cross-fades instead of sliding (after launch). */
const GROUP_OPTIONS: NativeStackNavigationOptions = { animation: 'fade' };
/** At launch the root falls back to the open group at once, under the fading splash. */
const LAUNCH_GROUP_OPTIONS: NativeStackNavigationOptions = { animation: 'none' };

const MODAL_PRESENTATIONS = new Set<NativeStackNavigationOptions['presentation']>([
  'modal',
  'transparentModal',
  'containedModal',
  'containedTransparentModal',
  'fullScreenModal',
  'formSheet',
  'pageSheet',
]);

/** Presentations that show as a sheet below the status bar on this platform. */
function isSheet(presentation: NativeStackNavigationOptions['presentation']): boolean {
  if (presentation === 'formSheet') return Platform.OS !== 'web';
  return Platform.OS === 'ios' && (presentation === 'modal' || presentation === 'pageSheet');
}

/** Screens inside a sheet keep the side and bottom insets but not the status bar one. */
function SheetSafeArea({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <SafeAreaInsetsContext value={{ ...insets, top: 0 }}>{children}</SafeAreaInsetsContext>;
}

/**
 * Wraps every screen. On iOS a native modal covers the app root, where the shared confirm, prompt
 * and action-sheet host lives, and iOS cannot present a dialog from under it; modal screens get their
 * own host, so `useConfirm()` & co. work there too.
 */
function screenLayout({ options, children }: { options: NativeStackNavigationOptions; children: ReactElement }): ReactElement {
  let screen = children;
  if (isSheet(options.presentation)) screen = <SheetSafeArea>{screen}</SheetSafeArea>;
  if (Platform.OS === 'ios' && MODAL_PRESENTATIONS.has(options.presentation)) screen = <DialogProvider>{screen}</DialogProvider>;
  return screen;
}

export function RootStack() {
  const theme = useTheme();
  const onboarding = useOnboardingStep() !== null;
  // False until a screen of the open group is shown for the first time (see LAUNCH_GROUP_OPTIONS).
  const [launched, setLaunched] = useState(false);
  const closedGroup = onboarding ? '(tabs)' : '(onboarding)';
  const groupOptions = launched ? GROUP_OPTIONS : LAUNCH_GROUP_OPTIONS;

  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bg } }}
      screenLayout={screenLayout}
      screenListeners={({ route }) => ({
        focus: () => {
          if (route.name !== closedGroup) setLaunched(true);
        },
      })}
    >
      <Stack.Protected guard={onboarding} redirectTo={{ name: '(tabs)' }}>
        <Stack.Screen name="(onboarding)" options={groupOptions} />
      </Stack.Protected>
      <Stack.Protected guard={!onboarding} redirectTo={{ name: '(onboarding)' }}>
        <Stack.Screen name="(tabs)" options={groupOptions} />
        {APP_ROUTES.map((route) => (
          <Stack.Screen key={route.name} name={route.name} options={PRESENTATION_OPTIONS[route.presentation]} />
        ))}
      </Stack.Protected>
      <Stack.Protected guard={IS_DEMO}>
        {DEV_ROUTES.map((name) => (
          <Stack.Screen key={name} name={name} />
        ))}
      </Stack.Protected>
    </Stack>
  );
}
