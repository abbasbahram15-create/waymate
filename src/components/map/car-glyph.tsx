import { StyleSheet, View } from 'react-native';
import Svg, { Ellipse, G, Path, Rect } from 'react-native-svg';

import { forceLTR } from '@/theme';
import { palette } from '@/theme/tokens';

export type CarGlyphKind = 'driver' | 'taxi';

export interface CarGlyphProps {
  /** `taxi` is saffron with a roof light, `driver` (private car offering rides) is lapis. */
  kind: CarGlyphKind;
  /**
   * Degrees clockwise the car points, relative to the glyph's own "up". On the map prefer the marker's
   * `rotation` (+ `flat`), which follows the map's rotation without redrawing the marker bitmap.
   */
  heading?: number;
  /** Box size in points (the glyph is square so any heading fits). Default 34. */
  size?: number;
}

/** The anchor for car markers: the glyph rotates around its centre. */
export const CAR_GLYPH_ANCHOR = { x: 0.5, y: 0.5 } as const;

const WHITE = palette.light.surface;
const GLASS = palette.light.text;
const HEADLIGHT = palette.light.accentSoft;
const TAILLIGHT = palette.light.danger;

/** Top-down car, nose up, drawn in a 32 × 32 box. */
export function CarGlyph({ kind, heading = 0, size = 34 }: CarGlyphProps) {
  const body = kind === 'taxi' ? palette.light.accent : palette.light.primary;
  return (
    <View style={[styles.root, { width: size, height: size }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <G transform={`rotate(${heading} 16 16)`}>
          <Ellipse cx={16} cy={17} rx={8.6} ry={14.2} fill={GLASS} fillOpacity={0.2} />
          {/* Side mirrors */}
          <Ellipse cx={8.7} cy={11.2} rx={1.5} ry={1} fill={body} stroke={WHITE} strokeWidth={0.8} />
          <Ellipse cx={23.3} cy={11.2} rx={1.5} ry={1} fill={body} stroke={WHITE} strokeWidth={0.8} />
          {/* Body */}
          <Rect x={9.25} y={3} width={13.5} height={26} rx={5.2} fill={body} stroke={WHITE} strokeWidth={1.5} />
          {/* Headlights and tail lights */}
          <Rect x={10.8} y={3.9} width={3} height={1.4} rx={0.7} fill={HEADLIGHT} />
          <Rect x={18.2} y={3.9} width={3} height={1.4} rx={0.7} fill={HEADLIGHT} />
          <Rect x={10.8} y={26.8} width={2.6} height={1.2} rx={0.6} fill={TAILLIGHT} />
          <Rect x={18.6} y={26.8} width={2.6} height={1.2} rx={0.6} fill={TAILLIGHT} />
          {/* Windscreen, roof, rear window */}
          <Path d="M11.2 10.6Q16 8.4 20.8 10.6L19.8 14H12.2Z" fill={GLASS} fillOpacity={0.78} />
          <Rect x={12.2} y={14.6} width={7.6} height={7.6} rx={1.6} fill={WHITE} fillOpacity={0.16} />
          <Path d="M12.2 22.8H19.8L20.7 25.4Q16 27 11.3 25.4Z" fill={GLASS} fillOpacity={0.7} />
          {kind === 'taxi' ? (
            <Rect x={13.4} y={16.6} width={5.2} height={3.2} rx={0.9} fill={WHITE} stroke={GLASS} strokeOpacity={0.55} strokeWidth={0.7} />
          ) : null}
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  root: forceLTR.style,
});
