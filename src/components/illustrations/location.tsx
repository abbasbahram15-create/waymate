import { Circle, Ellipse, Path } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop, Sparkle } from './shapes';

/** A big lapis pin with soft pulse rings on the ground. */
export function LocationArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Ellipse cx={80} cy={120} rx={50} ry={15} fill={p.lapisSoft} opacity={0.55} />
      <Ellipse cx={80} cy={120} rx={32} ry={9.5} fill={p.lapisSoft} />
      <Ellipse cx={80} cy={120} rx={14} ry={4.5} fill={p.lapis} opacity={0.45} />
      <Path d="M80 121 C70 107 49 93 49 70 A31 31 0 1 1 111 70 C111 93 90 107 80 121 Z" fill={p.lapis} />
      <Path d="M80 121 C90 107 111 93 111 70 A31 31 0 0 0 80 39 Z" fill={p.lapisDeep} opacity={0.55} />
      <Circle cx={80} cy={70} r={13} fill={p.card} />
      <Circle cx={80} cy={70} r={5.5} fill={p.saffron} />
      <Sparkle x={124} y={42} r={8} color={p.saffron} />
      <Circle cx={36} cy={52} r={3.5} fill={p.lapisSoft} />
      <Circle cx={128} cy={88} r={2.5} fill={p.saffronDeep} />
    </>
  );
}
