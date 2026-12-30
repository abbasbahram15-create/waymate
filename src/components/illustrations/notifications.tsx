import { Circle, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

/** A phone with a quiet banner and a saffron dot: notifications without sound. */
export function NotificationsArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Rect x={50} y={24} width={60} height={112} rx={15} fill={p.lapisDeep} />
      <Rect x={55} y={29} width={50} height={102} rx={11} fill={p.card} />
      <Rect x={72} y={33} width={16} height={4} rx={2} fill={p.lapisDeep} />
      <Rect x={62} y={100} width={36} height={5} rx={2.5} fill={p.cardLine} />
      <Rect x={62} y={110} width={24} height={5} rx={2.5} fill={p.cardLine} />
      <Rect x={30} y={63} width={100} height={32} rx={11} fill={p.shadow} />
      <Rect x={30} y={58} width={100} height={32} rx={11} fill={p.card} />
      <Rect x={30} y={58} width={100} height={32} rx={11} fill="none" stroke={p.cardLine} strokeWidth={1.5} />
      <Circle cx={46} cy={74} r={8.5} fill={p.lapis} />
      <Path d="M42.5 74.5 L45.2 77 L50 71.8" stroke={p.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Rect x={60} y={67} width={52} height={5.5} rx={2.75} fill={p.lapisSoft} />
      <Rect x={60} y={77} width={34} height={5.5} rx={2.75} fill={p.cardLine} />
      <Circle cx={128} cy={58} r={9} fill={p.card} />
      <Circle cx={128} cy={58} r={6.5} fill={p.saffron} />
    </>
  );
}
