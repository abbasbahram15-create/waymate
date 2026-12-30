import { Circle, Path, Rect } from 'react-native-svg';

import type { IllustrationPalette } from './palette';
import { Backdrop } from './shapes';

const COLUMNS = [54, 72, 90, 108];
const ROWS = [76, 92, 108];

/** A calendar with tomorrow marked in saffron. */
export function TripsArt({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Backdrop p={p} />
      <Rect x={36} y={42} width={88} height={84} rx={14} fill={p.shadow} />
      <Rect x={36} y={38} width={88} height={84} rx={14} fill={p.card} />
      <Path d="M36 52 A14 14 0 0 1 50 38 H110 A14 14 0 0 1 124 52 V58 H36 Z" fill={p.lapis} />
      <Rect x={54} y={30} width={7} height={17} rx={3.5} fill={p.lapisDeep} />
      <Rect x={99} y={30} width={7} height={17} rx={3.5} fill={p.lapisDeep} />
      {ROWS.map((y) =>
        COLUMNS.map((x) =>
          x === 90 && y === 92 ? null : <Rect key={`${x}-${y}`} x={x - 5} y={y - 5} width={10} height={10} rx={3} fill={p.cardLine} />,
        ),
      )}
      <Circle cx={90} cy={92} r={10} fill={p.saffron} />
      <Path d="M85.5 92.5 L88.8 95.6 L94.8 89" stroke={p.onSaffron} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={130} cy={44} r={3} fill={p.saffronDeep} />
      <Circle cx={30} cy={100} r={2.5} fill={p.lapisSoft} />
    </>
  );
}
