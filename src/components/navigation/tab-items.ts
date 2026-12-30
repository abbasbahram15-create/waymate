/**
 * The four tabs (docs/SPEC.md §4), shared by the native tab bar and the web tab bar.
 * Icons are Ionicons: outlined when idle, filled when selected.
 */
import type { IonIconName } from '@/components/ui';

/** Routes of the `(tabs)` group, in tab order. */
export const TAB_ROUTES = ['index', 'rides', 'inbox', 'profile'] as const;
export type TabRoute = (typeof TAB_ROUTES)[number];

export interface TabItem {
  name: TabRoute;
  /** `common:` key of the label. */
  label: 'tabs.drive' | 'tabs.rides' | 'tabs.inbox' | 'tabs.profile';
  icon: IonIconName;
  selectedIcon: IonIconName;
  /** Shows the unread chat count. */
  unreadBadge?: boolean;
}

export const TAB_ITEMS: readonly TabItem[] = [
  { name: 'index', label: 'tabs.drive', icon: 'navigate-outline', selectedIcon: 'navigate' },
  { name: 'rides', label: 'tabs.rides', icon: 'car-outline', selectedIcon: 'car' },
  { name: 'inbox', label: 'tabs.inbox', icon: 'chatbubbles-outline', selectedIcon: 'chatbubbles', unreadBadge: true },
  { name: 'profile', label: 'tabs.profile', icon: 'person-outline', selectedIcon: 'person' },
];
