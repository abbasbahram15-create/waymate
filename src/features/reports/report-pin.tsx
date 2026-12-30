import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { mapPinLayout, type MapPinSize } from '@/components/map/map-pin';
import { forceLTR } from '@/theme';
import { palette, onReportColors, reportColors } from '@/theme/tokens';
import type { ReportType } from '@/services/types';

import { ReportGlyph } from './report-icons';

const VIEW_W = 106;
const VIEW_H = 133;
const PIN_PATH = 'M53 133C47 121 7 91 7 53A46 46 0 1 1 99 53C99 91 59 121 53 133Z';
const WHITE = palette.light.surface;
const INK = palette.light.text;

export interface ReportPinProps {
  type: ReportType;
  size?: MapPinSize;
  /** 0..1, from `reportOpacity` (older reports fade). */
  opacity?: number;
  /** Ring in saffron around the head: the viewer's own report. */
  mine?: boolean;
  selected?: boolean;
  /** Touch size (navigation needs bigger targets). */
  minTouchSize?: number;
}

/** Teardrop pin in the report's colour with its custom glyph. The tip sits on the coordinate. */
export function ReportPin({ type, size = 'md', opacity = 1, mine = false, selected = false, minTouchSize }: ReportPinProps) {
  const { width, height, pinWidth, pinHeight, padX, padTop } = mapPinLayout(size, selected, minTouchSize);
  const color = reportColors[type];
  const head = (pinWidth * 99) / VIEW_W;
  const glyph = Math.round(pinWidth * 0.56);
  const headX = padX + pinWidth / 2;
  const headY = padTop + pinWidth / 2;
  const ring = head + 9;
  return (
    <View style={[styles.root, { width, height, opacity }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {mine ? (
        <View
          style={{
            position: 'absolute',
            width: ring,
            height: ring,
            borderRadius: ring / 2,
            left: headX - ring / 2,
            top: headY - ring / 2,
            borderWidth: 3,
            borderColor: palette.light.accent,
          }}
        />
      ) : null}
      <Svg width={pinWidth} height={pinHeight} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} style={{ position: 'absolute', left: padX, top: padTop }}>
        <Path d={PIN_PATH} fill="none" stroke={INK} strokeOpacity={0.22} strokeWidth={11} strokeLinejoin="round" />
        <Path d={PIN_PATH} fill={color} stroke={WHITE} strokeWidth={7} strokeLinejoin="round" />
      </Svg>
      <View style={{ position: 'absolute', left: headX - glyph / 2, top: headY - glyph / 2, width: glyph, height: glyph }}>
        <ReportGlyph type={type} size={glyph} color={onReportColors[type]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ root: forceLTR.style });
