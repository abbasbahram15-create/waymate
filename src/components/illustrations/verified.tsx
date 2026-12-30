import { Circle, Path } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop, Sparkle } from './shapes';

const SHIELD = 'M80 28 L117 40 V76 C117 101 100 118 80 127 C60 118 43 101 43 76 V40 Z';

/** A lapis shield with a check, crowned by a saffron eight-pointed star. */
export function VerifiedArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Path d={SHIELD} fill={p.lapis} />
      <Path d="M80 28 L117 40 V76 C117 101 100 118 80 127 Z" fill={p.lapisDeep} opacity={0.45} />
      <Path d="M80 39 L107 48 V76 C107 94 95 107 80 115" stroke={p.white} strokeOpacity={0.25} strokeWidth={2.5} strokeLinecap="round" fill="none" />
      <Path d="M63 78 L75 90 L98 66" stroke={p.white} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Sparkle x={121} y={36} r={12} color={p.saffron} />
      <Sparkle x={38} y={110} r={6} color={p.saffronDeep} />
      <Circle cx={34} cy={52} r={3} fill={p.lapisSoft} />
    </>
  );
}
