import { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

/** A saffron taxi with tomorrow's booking checked on a little calendar. */
export function RidesArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Ellipse cx={82} cy={122} rx={54} ry={6} fill={p.shadow} />
      <Path d="M48 90 L60 68 Q63 62 70 62 H100 Q107 62 111 68 L123 90 Z" fill={p.saffron} />
      <Path d="M59 88 L67 71 Q69 68 73 68 H84 V88 Z" fill={p.lapisSoft} />
      <Path d="M88 68 H98 Q102 68 104 71 L112 88 H88 Z" fill={p.lapisSoft} />
      <Rect x={76} y={53} width={20} height={9} rx={3} fill={p.lapis} />
      <Rect x={28} y={86} width={110} height={30} rx={13} fill={p.saffron} />
      <Rect x={28} y={98} width={110} height={6} fill={p.saffronDeep} />
      <Path d="M86 90 V114" stroke={p.saffronDeep} strokeWidth={2} />
      <Rect x={131} y={91} width={6} height={7} rx={2} fill={p.card} />
      <Rect x={29} y={92} width={5} height={6} rx={2} fill={p.lapisDeep} />
      <Circle cx={54} cy={116} r={13} fill={p.ink} />
      <Circle cx={54} cy={116} r={5} fill={p.inkSoft} />
      <Circle cx={112} cy={116} r={13} fill={p.ink} />
      <Circle cx={112} cy={116} r={5} fill={p.inkSoft} />
      {/* Calendar badge */}
      <Rect x={24} y={28} width={36} height={36} rx={9} fill={p.card} />
      <Path d="M24 37 A9 9 0 0 1 33 28 H51 A9 9 0 0 1 60 37 V40 H24 Z" fill={p.lapis} />
      <Path d="M33 52 L39.5 58 L51 46.5" stroke={p.palm} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={124} cy={40} r={3} fill={p.saffronDeep} />
      <Circle cx={134} cy={54} r={2} fill={p.lapisSoft} />
    </>
  );
}
