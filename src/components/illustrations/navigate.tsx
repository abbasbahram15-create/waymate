import { Circle, Path } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop, Sparkle } from './shapes';

const ROUTE = 'M46 126 C46 104 68 100 82 92 C98 82 114 78 114 56';

/** A calm route from the position arrow to a saffron destination pin. */
export function NavigateArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Path d="M28 70 H132 M28 102 H132 M60 24 V136 M100 24 V136" stroke={p.backdropDeep} strokeWidth={3} strokeLinecap="round" />
      <Path d={ROUTE} stroke={p.card} strokeWidth={18} strokeLinecap="round" fill="none" />
      <Path d={ROUTE} stroke={p.lapis} strokeWidth={11} strokeLinecap="round" fill="none" />
      <Path d={ROUTE} stroke={p.white} strokeWidth={2.5} strokeLinecap="round" strokeDasharray="1 9" fill="none" opacity={0.85} />
      <Path d="M114 60 C108 51 100 45 100 36 A14 14 0 1 1 128 36 C128 45 120 51 114 60 Z" fill={p.saffron} />
      <Circle cx={114} cy={36} r={5.5} fill={p.card} />
      <Circle cx={46} cy={126} r={16} fill={p.card} />
      <Circle cx={46} cy={126} r={12.5} fill={p.lapisDeep} />
      <Path d="M46 117.5 L52.5 132 L46 128.2 L39.5 132 Z" fill={p.white} />
      <Sparkle x={42} y={50} r={7} color={p.saffron} />
      <Circle cx={130} cy={98} r={3.5} fill={p.lapisSoft} />
      <Circle cx={30} cy={92} r={2.5} fill={p.saffronDeep} />
    </>
  );
}
