/**
 * Colour helpers for map overlays. Overlays (accuracy halos, circles, glyph shadows) need translucent
 * versions of palette colours; the palette itself stays the single source of hex values.
 */

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#RGB` / `#RRGGBB` → `rgba(r, g, b, alpha)`. Other colour strings are returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const match = HEX.exec(color.trim());
  if (!match) return color;
  let hex = match[1];
  if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c);
  const value = Number.parseInt(hex, 16);
  const r = (value >> 16) & 0xff;
  const g = (value >> 8) & 0xff;
  const b = value & 0xff;
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
