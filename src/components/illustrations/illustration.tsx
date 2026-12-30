import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg from 'react-native-svg';

import { useTheme } from '@/theme';

import { ArrivedArt } from './arrived';
import { CommunityArt } from './community';
import { ErrorArt } from './error';
import { InboxArt } from './inbox';
import { LocationArt } from './location';
import { NavigateArt } from './navigate';
import { NotificationsArt } from './notifications';
import { OfflineArt } from './offline';
import { illustrationPalette, type IllustrationPalette } from './palette';
import { RidesArt } from './rides';
import { SafetyArt } from './safety';
import { SearchArt } from './search';
import { TripsArt } from './trips';
import { VerifiedArt } from './verified';

export type IllustrationName =
  | 'navigate'
  | 'community'
  | 'rides'
  | 'location'
  | 'notifications'
  | 'inbox'
  | 'trips'
  | 'search'
  | 'offline'
  | 'error'
  | 'verified'
  | 'safety'
  | 'arrived';

export const ILLUSTRATION_NAMES: readonly IllustrationName[] = [
  'navigate',
  'community',
  'rides',
  'location',
  'notifications',
  'inbox',
  'trips',
  'search',
  'offline',
  'error',
  'verified',
  'safety',
  'arrived',
];

export interface IllustrationProps {
  name: IllustrationName;
  /** Width and height in pt (default 160). */
  size?: number;
  style?: StyleProp<ViewStyle>;
}

function Art({ name, p }: { name: IllustrationName; p: IllustrationPalette }) {
  switch (name) {
    case 'navigate':
      return <NavigateArt p={p} />;
    case 'community':
      return <CommunityArt p={p} />;
    case 'rides':
      return <RidesArt p={p} />;
    case 'location':
      return <LocationArt p={p} />;
    case 'notifications':
      return <NotificationsArt p={p} />;
    case 'inbox':
      return <InboxArt p={p} />;
    case 'trips':
      return <TripsArt p={p} />;
    case 'search':
      return <SearchArt p={p} />;
    case 'offline':
      return <OfflineArt p={p} />;
    case 'error':
      return <ErrorArt p={p} />;
    case 'verified':
      return <VerifiedArt p={p} />;
    case 'safety':
      return <SafetyArt p={p} />;
    case 'arrived':
      return <ArrivedArt p={p} />;
  }
}

/**
 * On-brand illustration (lapis, saffron, sand) for empty states, onboarding and permissions.
 * Decorative: hidden from screen readers; the surrounding title says what it means.
 */
export function Illustration({ name, size = 160, style }: IllustrationProps) {
  const { scheme } = useTheme();
  return (
    <View
      style={[styles.box, { width: size, height: size }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    >
      <Svg width={size} height={size} viewBox="0 0 160 160">
        <Art name={name} p={illustrationPalette(scheme)} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
});
