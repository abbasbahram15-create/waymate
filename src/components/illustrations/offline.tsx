import { Circle, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

/** A soft cloud crossed by a saffron line: no connection right now. */
export function OfflineArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Rect x={36} y={88} width={92} height={26} rx={13} fill={p.shadow} />
      <Circle cx={60} cy={84} r={19} fill={p.lapisSoft} />
      <Circle cx={86} cy={72} r={26} fill={p.lapisSoft} />
      <Circle cx={109} cy={88} r={16} fill={p.lapisSoft} />
      <Rect x={36} y={84} width={89} height={26} rx={13} fill={p.lapisSoft} />
      <Path d="M70 64 A18 18 0 0 1 98 58" stroke={p.card} strokeWidth={5} strokeLinecap="round" fill="none" opacity={0.8} />
      <Path d="M46 46 L116 116" stroke={p.backdrop} strokeWidth={14} strokeLinecap="round" />
      <Path d="M46 46 L116 116" stroke={p.saffron} strokeWidth={7} strokeLinecap="round" />
      <Circle cx={124} cy={48} r={3.5} fill={p.lapisSoft} />
      <Circle cx={34} cy={122} r={2.5} fill={p.saffronDeep} />
    </>
  );
}
