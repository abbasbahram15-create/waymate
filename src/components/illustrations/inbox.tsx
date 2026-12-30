import { Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop, Sparkle } from './shapes';

/** Two chat bubbles: theirs on paper, yours in lapis. */
export function InboxArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Path d="M44 82 L36 100 L60 86 Z" fill={p.card} />
      <Rect x={24} y={38} width={82} height={50} rx={19} fill={p.card} />
      <Rect x={39} y={53} width={50} height={6} rx={3} fill={p.cardLine} />
      <Rect x={39} y={66} width={32} height={6} rx={3} fill={p.cardLine} />
      <Path d="M118 116 L130 134 L104 122 Z" fill={p.lapis} />
      <Rect x={56} y={78} width={82} height={48} rx={19} fill={p.lapis} />
      <Rect x={71} y={92} width={48} height={6} rx={3} fill={p.white} opacity={0.92} />
      <Rect x={71} y={105} width={28} height={6} rx={3} fill={p.white} opacity={0.6} />
      <Sparkle x={126} y={46} r={7} color={p.saffron} />
      <Rect x={118} y={60} width={6} height={6} rx={3} fill={p.lapisSoft} />
    </>
  );
}
