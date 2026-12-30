import { Circle, Path } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop, Sparkle } from './shapes';

/** A soft shield holding a location pin: trip sharing and safety tools. */
export function SafetyArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Path d="M80 26 L119 39 V76 C119 102 101 120 80 129 C59 120 41 102 41 76 V39 Z" fill={p.lapisSoft} />
      <Path d="M80 36 L109 46 V76 C109 96 96 110 80 118 C64 110 51 96 51 76 V46 Z" fill={p.card} />
      <Path d="M80 103 C73 93 62 85 62 72 A18 18 0 1 1 98 72 C98 85 87 93 80 103 Z" fill={p.lapis} />
      <Circle cx={80} cy={72} r={8} fill={p.card} />
      <Circle cx={80} cy={72} r={3.6} fill={p.saffron} />
      <Sparkle x={36} y={48} r={7} color={p.saffron} />
      <Circle cx={128} cy={58} r={4} fill={p.saffronDeep} />
      <Circle cx={124} cy={112} r={3} fill={p.lapisSoft} />
    </>
  );
}
