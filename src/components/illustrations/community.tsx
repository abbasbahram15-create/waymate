import { Circle, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

/** A road with neighbours' reports floating above it: police, a hazard, a thank-you check. */
export function CommunityArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Path d="M74 82 H86 L106.3 144.9 A70 70 0 0 1 53.7 144.9 Z" fill={p.road} />
      <Path d="M80 92 V100 M80 110 V120 M80 131 V144" stroke={p.white} strokeWidth={3} strokeLinecap="round" opacity={0.9} />
      {/* Police (lapis) */}
      <Path d="M44 86 L38 76 H50 Z" fill={p.lapis} />
      <Circle cx={44} cy={64} r={16} fill={p.lapis} />
      <Path d="M44 54.5 L52 57.5 V64 C52 69.5 48.5 73 44 74.5 C39.5 73 36 69.5 36 64 V57.5 Z" fill={p.white} />
      {/* Hazard (saffron, larger) */}
      <Path d="M80 64 L73 52 H87 Z" fill={p.saffron} />
      <Circle cx={80} cy={38} r={20} fill={p.saffron} />
      <Path d="M80 25 L92 46 H68 Z" fill={p.card} strokeLinejoin="round" stroke={p.card} strokeWidth={3} />
      <Rect x={78.4} y={31} width={3.2} height={8.5} rx={1.6} fill={p.saffronDeep} />
      <Circle cx={80} cy={42.6} r={1.9} fill={p.saffronDeep} />
      {/* Thanks (palm) */}
      <Path d="M116 86 L110 76 H122 Z" fill={p.palm} />
      <Circle cx={116} cy={64} r={16} fill={p.palm} />
      <Path d="M108.5 64.5 L114 70 L124 59.5" stroke={p.white} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={62} cy={100} r={2.5} fill={p.lapisSoft} />
      <Circle cx={100} cy={102} r={2.5} fill={p.saffronDeep} />
    </>
  );
}
