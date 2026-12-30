import { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

/** Road works: a striped traffic cone and a lapis warning sign. Something went wrong, calmly. */
export function ErrorArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Ellipse cx={80} cy={124} rx={50} ry={5} fill={p.shadow} />
      {/* Sign */}
      <Rect x={108} y={64} width={5} height={58} rx={2.5} fill={p.inkSoft} />
      <Path d="M110.5 37 L131 57.5 L110.5 78 L90 57.5 Z" fill={p.lapis} stroke={p.lapis} strokeWidth={5} strokeLinejoin="round" />
      <Rect x={108.8} y={46} width={3.4} height={14} rx={1.7} fill={p.white} />
      <Circle cx={110.5} cy={66} r={2.3} fill={p.white} />
      {/* Cone */}
      <Path d="M64 48 Q70 42 76 48 L91 116 H49 Z" fill={p.saffron} />
      <Path d="M60.5 64 H79.5 L81.8 74 H58.2 Z" fill={p.white} />
      <Path d="M56 84 H84 L86.4 95 H53.6 Z" fill={p.white} />
      <Rect x={40} y={114} width={60} height={10} rx={4} fill={p.saffronDeep} />
      <Circle cx={36} cy={58} r={3.5} fill={p.lapisSoft} />
      <Circle cx={46} cy={40} r={2.5} fill={p.saffronDeep} />
    </>
  );
}
