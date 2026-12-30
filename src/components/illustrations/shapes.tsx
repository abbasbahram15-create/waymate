import { Circle, Path } from 'react-native-svg';

import type { IllustrationPalette } from './palette';

/** Path of an eight-pointed star (the Ishtar star), used as a small sparkle. */
export function starPath(cx: number, cy: number, r: number, innerRatio = 0.45): string {
  const points: string[] = [];
  for (let i = 0; i < 16; i++) {
    const radius = i % 2 === 0 ? r : r * innerRatio;
    const angle = (Math.PI / 8) * i - Math.PI / 2;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cy + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return `M${points.join(' L')} Z`;
}

export function Backdrop({ p }: { p: IllustrationPalette }) {
  return (
    <>
      <Circle cx={80} cy={80} r={70} fill={p.backdrop} />
      <Circle cx={80} cy={80} r={70} fill="none" stroke={p.backdropDeep} strokeWidth={1.5} strokeDasharray="2 6" strokeLinecap="round" />
    </>
  );
}

export function Sparkle({ x, y, r, color }: { x: number; y: number; r: number; color: string }) {
  return <Path d={starPath(x, y, r)} fill={color} />;
}
