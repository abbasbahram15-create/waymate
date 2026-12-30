import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useFormat, type Formatters } from '@/i18n/format';
import { forceLTR } from '@/theme';
import { layout, palette } from '@/theme/tokens';

import { withAlpha } from './colors';

/** An icon from the two glyph sets the app uses (same shape as the UI kit's `IconSpec`). */
export type MapIconSpec =
  | { name: ComponentProps<typeof Ionicons>['name']; set?: 'ion' }
  | { name: ComponentProps<typeof MaterialCommunityIcons>['name']; set: 'mci' };

/** Pin width in points. */
export const MAP_PIN_SIZES = { sm: 28, md: 36, lg: 44 } as const;
export type MapPinSize = keyof typeof MAP_PIN_SIZES;

/** The tip of the pin sits on the coordinate: pass this as the marker's `anchor`. */
export const MAP_PIN_ANCHOR = { x: 0.5, y: 1 } as const;

export interface MapPinProps {
  icon: MapIconSpec;
  /** Fill colour of the pin (report colour, primary...). */
  color: string;
  /** Icon colour on top of `color`. Default white. */
  iconColor?: string;
  size?: MapPinSize;
  /** Bigger, with a soft halo. Bump the marker `version` when it changes. */
  selected?: boolean;
  /** Dimmed (expired, filtered out, not the focus). */
  faded?: boolean;
  /**
   * Small count or label on the top-right of the head. Numbers use the app's digits (Arabic-Indic in Arabic
   * and Kurdish unless the user chose Western digits) and show as "99+" above 99; strings show as given.
   * Put the language and digits setting in the marker `version`, so native maps redraw the pin when they change.
   */
  badge?: string | number;
  /** Marks the user's own item (saffron dot on the top-left of the head). */
  mine?: boolean;
  /**
   * Smallest touch area in points. The pin's box grows with transparent space above and beside the pin, so
   * the tip stays on the coordinate. Default `layout.minTouch`; use `layout.navTouch` while navigating.
   * Bump the marker `version` when it changes.
   */
  minTouchSize?: number;
}

/**
 * Teardrop map pin drawn in a 106 × 133 box: head circle centred at (53, 53) with radius 46, tip at the
 * bottom centre (53, 133), so `MAP_PIN_ANCHOR` puts the tip exactly on the coordinate.
 */
const VIEW_W = 106;
const VIEW_H = 133;
const PIN_PATH = 'M53 133C47 121 7 91 7 53A46 46 0 1 1 99 53C99 91 59 121 53 133Z';
const SELECTED_SCALE = 1.15;

const WHITE = palette.light.surface;
const INK = palette.light.text;
/** Bigger counts show as "99+". */
const MAX_BADGE_COUNT = 99;

function badgeText(badge: string | number, format: Formatters): string {
  if (typeof badge === 'string') return badge;
  const count = Math.max(0, Math.round(badge));
  return count > MAX_BADGE_COUNT ? `${format.number(MAX_BADGE_COUNT)}+` : format.number(count);
}

/** The pin's box: the drawn pin plus the space around it (`padX` on each side, `padTop` above). */
export interface MapPinLayout {
  width: number;
  height: number;
  pinWidth: number;
  pinHeight: number;
  padX: number;
  padTop: number;
}

export function mapPinLayout(size: MapPinSize, selected: boolean, minTouchSize: number = layout.minTouch): MapPinLayout {
  const base = MAP_PIN_SIZES[size];
  const pinWidth = Math.round(base * (selected ? SELECTED_SCALE : 1));
  const pinHeight = Math.round((pinWidth * VIEW_H) / VIEW_W);
  // Room for the badge and the halo, grown to the touch size. Nothing goes below the pin: the tip stays at
  // the bottom centre of the box, where MAP_PIN_ANCHOR puts the coordinate.
  const padX = Math.max(Math.round(base * 0.34), Math.ceil((minTouchSize - pinWidth) / 2));
  const padTop = Math.max(Math.round(base * 0.26), Math.ceil(minTouchSize - pinHeight));
  return { width: pinWidth + padX * 2, height: pinHeight + padTop, pinWidth, pinHeight, padX, padTop };
}

/**
 * Teardrop pin with a glyph, readable on both the light and dark map: white ring plus a thin dark
 * outline. Physical left/top positioning on purpose: map overlays never mirror in RTL.
 */
export function MapPin({
  icon,
  color,
  iconColor = WHITE,
  size = 'md',
  selected = false,
  faded = false,
  badge,
  mine = false,
  minTouchSize,
}: MapPinProps) {
  const format = useFormat();
  const { width, height, pinWidth, pinHeight, padX, padTop } = mapPinLayout(size, selected, minTouchSize);
  const headX = padX + pinWidth / 2;
  const headY = padTop + pinWidth / 2;
  const headDiameter = (pinWidth * 99) / VIEW_W;
  const iconSize = Math.round(pinWidth * 0.5);
  const haloSize = headDiameter + 12;
  const badgeHeight = Math.max(16, Math.round(MAP_PIN_SIZES[size] * 0.46));
  const dotSize = Math.max(9, Math.round(pinWidth * 0.3));
  const corner = pinWidth * 0.36;

  return (
    <View
      style={[styles.root, { width, height, opacity: faded ? 0.45 : 1 }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {selected ? (
        <View
          style={[
            styles.halo,
            {
              width: haloSize,
              height: haloSize,
              borderRadius: haloSize / 2,
              left: headX - haloSize / 2,
              top: headY - haloSize / 2,
              backgroundColor: withAlpha(color, 0.28),
            },
          ]}
        />
      ) : null}
      <Svg width={pinWidth} height={pinHeight} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} style={{ position: 'absolute', left: padX, top: padTop }}>
        <Path d={PIN_PATH} fill="none" stroke={INK} strokeOpacity={0.22} strokeWidth={11} strokeLinejoin="round" />
        <Path d={PIN_PATH} fill={color} stroke={WHITE} strokeWidth={7} strokeLinejoin="round" />
      </Svg>
      <View style={[styles.iconBox, { width: iconSize, height: iconSize, left: headX - iconSize / 2, top: headY - iconSize / 2 }]}>
        {icon.set === 'mci' ? (
          <MaterialCommunityIcons name={icon.name} size={iconSize} color={iconColor} allowFontScaling={false} />
        ) : (
          <Ionicons name={icon.name} size={iconSize} color={iconColor} allowFontScaling={false} />
        )}
      </View>
      {mine ? (
        <View
          style={[
            styles.dot,
            { width: dotSize, height: dotSize, borderRadius: dotSize / 2, left: headX - corner - dotSize / 2, top: headY - corner - dotSize / 2 },
          ]}
        />
      ) : null}
      {badge !== undefined && badge !== '' ? (
        <View
          style={[
            styles.badge,
            {
              height: badgeHeight,
              minWidth: badgeHeight,
              borderRadius: badgeHeight / 2,
              left: headX + corner - badgeHeight / 2,
              top: headY - corner - badgeHeight / 2,
            },
          ]}
        >
          <Text style={[styles.badgeText, { fontSize: Math.round(badgeHeight * 0.62), lineHeight: badgeHeight - 3 }]} allowFontScaling={false} numberOfLines={1}>
            {badgeText(badge, format)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: forceLTR.style,
  halo: {
    position: 'absolute',
  },
  iconBox: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    backgroundColor: palette.light.accent,
    borderWidth: 2,
    borderColor: WHITE,
  },
  badge: {
    position: 'absolute',
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: INK,
    borderWidth: 1.5,
    borderColor: WHITE,
  },
  badgeText: {
    color: WHITE,
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
  },
});
