import { Circle, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop, Sparkle } from './shapes';

/** A magnifier finding a saffron pin on a small city map with a river. */
export function SearchArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Rect x={26} y={38} width={92} height={80} rx={14} fill={p.shadow} />
      <Rect x={26} y={34} width={92} height={80} rx={14} fill={p.card} />
      <Path d="M26 66 H118 M58 34 V114" stroke={p.cardLine} strokeWidth={6} />
      <Path d="M28 96 C46 90 60 102 80 96 S106 86 116 88" stroke={p.lapisSoft} strokeWidth={7} strokeLinecap="round" fill="none" />
      <Circle cx={92} cy={80} r={25} fill={p.card} opacity={0.55} />
      <Path d="M92 85 C87 79 82 75 82 69 A10 10 0 1 1 102 69 C102 75 97 79 92 85 Z" fill={p.saffron} />
      <Circle cx={92} cy={69} r={4} fill={p.card} />
      <Path d="M110 98 L127 115" stroke={p.lapisDeep} strokeWidth={12} strokeLinecap="round" />
      <Circle cx={92} cy={80} r={25} fill="none" stroke={p.lapis} strokeWidth={8} />
      <Sparkle x={128} y={42} r={7} color={p.saffron} />
      <Circle cx={36} cy={126} r={3} fill={p.lapisSoft} />
    </>
  );
}
