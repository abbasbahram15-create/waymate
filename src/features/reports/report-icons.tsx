/**
 * Custom glyph per report type, drawn on a 24 x 24 grid. They are symbols (not text) so they are never
 * mirrored in RTL; the colour comes from `onReportColors` so they stay readable on every report colour.
 */
import { Platform } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import type { ReportType } from '@/services/types';

/** Decorative: the label next to it says what it is. The two phone props are not valid on a web <svg>. */
const HIDDEN =
  Platform.OS === 'web'
    ? ({ 'aria-hidden': true } as const)
    : ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const);

export interface ReportGlyphProps {
  type: ReportType;
  size?: number;
  color: string;
}

export function ReportGlyph({ type, size = 24, color }: ReportGlyphProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...HIDDEN}>
      <Shape type={type} color={color} />
    </Svg>
  );
}

function Shape({ type, color }: { type: ReportType; color: string }) {
  switch (type) {
    case 'traffic':
      // Two cars nose to tail.
      return (
        <>
          <Path d="M2 15.5V13l1.6-3.6A2 2 0 0 1 5.4 8.2h4.2a2 2 0 0 1 1.8 1.2L13 13v2.5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z" fill={color} />
          <Path d="M13.5 17.5V15l1.4-3.2a1.8 1.8 0 0 1 1.6-1.1h3.2a1.8 1.8 0 0 1 1.6 1.1l1.4 3.2v2.5a1 1 0 0 1-1 1h-7.2a1 1 0 0 1-1-1Z" fill={color} opacity={0.72} />
          <Circle cx={5} cy={17.2} r={1.7} fill={color} />
          <Circle cx={10.4} cy={17.2} r={1.7} fill={color} />
        </>
      );
    case 'police':
      // Badge: shield with a star-like notch.
      return (
        <>
          <Path
            fillRule="evenodd"
            d="M12 2.5 4.5 5.2v6.1c0 4.6 3.1 8.2 7.5 10.2 4.4-2 7.5-5.6 7.5-10.2V5.2L12 2.5Zm0 4.2 1.3 2.7 3 .4-2.2 2.1.55 3L12 13.4l-2.65 1.5.55-3-2.2-2.1 3-.4L12 6.7Z"
            fill={color}
          />
        </>
      );
    case 'accident':
      // Impact burst.
      return (
        <Path
          d="m12 2 2.2 4.6 4.7-2.1-1.1 5 4.7 1.9-4.4 2.6 1.6 4.8-4.9-1.1L12 22l-2.8-4.3-4.9 1.1 1.6-4.8L1.5 11.4l4.7-1.9-1.1-5 4.7 2.1L12 2Z"
          fill={color}
        />
      );
    case 'hazard':
      // Warning triangle with an exclamation mark cut out.
      return (
        <Path
          fillRule="evenodd"
          d="M10.7 3.9a1.5 1.5 0 0 1 2.6 0l8.2 14.2a1.5 1.5 0 0 1-1.3 2.25H3.8a1.5 1.5 0 0 1-1.3-2.25L10.7 3.9ZM11 9v5h2V9h-2Zm1 6.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z"
          fill={color}
        />
      );
    case 'checkpoint':
      // Barrier arm on two posts: traffic being held or slowed.
      return (
        <>
          <Rect x={3} y={9} width={18} height={4.4} rx={1} fill={color} />
          <Path d="M7 9v4.4M11 9v4.4M15 9v4.4M19 9v4.4" stroke="#00000033" strokeWidth={1.6} />
          <Rect x={4} y={13.4} width={2.4} height={7} rx={0.6} fill={color} />
          <Rect x={17.6} y={13.4} width={2.4} height={7} rx={0.6} fill={color} />
          <Rect x={4} y={4} width={2.4} height={5} rx={0.6} fill={color} />
        </>
      );
    case 'closure':
      // "No entry": round sign with a bar.
      return (
        <Path
          fillRule="evenodd"
          d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19ZM6.6 10.8h10.8v2.4H6.6v-2.4Z"
          fill={color}
        />
      );
  }
}
