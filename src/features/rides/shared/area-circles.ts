import { withAlpha } from "@/components/map/colors";
import type { MapCircle } from "@/components/map";
import type { ColorTokens } from "@/theme/tokens";
import type { DriverBase } from "@/services/types";

/**
 * Soft circles for a driver's approximate areas (home in lapis, work in saffron). Drivers are only ever drawn as areas:
 * the centre is already grid-snapped by the backend and no point marker is drawn on it.
 */
export function areaCircles(
  bases: readonly DriverBase[],
  colors: Pick<ColorTokens, "primary" | "accent">,
  opts: { idPrefix?: string; emphasis?: "normal" | "strong" | "faint" } = {},
): MapCircle[] {
  const { idPrefix = "area", emphasis = "normal" } = opts;
  const fill =
    emphasis === "strong" ? 0.24 : emphasis === "faint" ? 0.08 : 0.15;
  const stroke =
    emphasis === "strong" ? 0.9 : emphasis === "faint" ? 0.35 : 0.6;
  return bases.map((base) => {
    const color = base.kind === "home" ? colors.primary : colors.accent;
    return {
      id: `${idPrefix}-${base.kind}`,
      center: base.approxCenter,
      radiusM: base.approxRadiusM,
      fillColor: withAlpha(color, fill),
      strokeColor: withAlpha(color, stroke),
      strokeWidth: emphasis === "strong" ? 2 : 1.5,
      zIndex: emphasis === "strong" ? 2 : 1,
    };
  });
}
