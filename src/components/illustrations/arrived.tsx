import { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

const ROAD = 'M47 131 C47 115 60 110 74 106 C86 103 94 102 98 98';

/** The road ends at a small mound with a saffron flag, with a little quiet confetti. */
export function ArrivedArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Ellipse cx={102} cy={98} rx={26} ry={7} fill={p.backdropDeep} />
      <Path d={ROAD} stroke={p.road} strokeWidth={14} strokeLinecap="round" fill="none" />
      <Path d={ROAD} stroke={p.white} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="5 7" fill="none" opacity={0.9} />
      <Rect x={101} y={36} width={4} height={62} rx={2} fill={p.line} />
      <Path d="M105 38 H132 L124 49.5 L132 61 H105 Z" fill={p.saffron} />
      <Circle cx={103} cy={36} r={4} fill={p.saffronDeep} />
      {/* Confetti */}
      <Path d="M60 48 l6 -4 M80 30 l-2 7 M136 78 l6 3" stroke={p.lapis} strokeWidth={4} strokeLinecap="round" />
      <Path d="M74 62 l5 3 M44 80 l5 -3 M124 24 l4 5" stroke={p.palm} strokeWidth={4} strokeLinecap="round" />
      <Circle cx={88} cy={50} r={3} fill={p.saffron} />
      <Circle cx={52} cy={34} r={2.5} fill={p.saffronDeep} />
      <Circle cx={130} cy={96} r={2.5} fill={p.saffron} />
    </>
  );
}
