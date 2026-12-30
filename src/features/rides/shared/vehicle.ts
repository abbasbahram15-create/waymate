import { i18n } from "@/i18n";
import type { LanguageCode, Vehicle } from "@/services/types";
import { carColors } from "@/theme/tokens";

/** "White" → the translated colour name when we know it. */
export function colorName(color: string, language: LanguageCode): string {
  const key = color.trim().toLowerCase();
  if (key in carColors)
    return i18n.getFixedT(
      language,
      "rides",
    )(`colors.${key as keyof typeof carColors}`);
  return color;
}

/** "Kia Cerato, White" */
export function vehicleName(
  vehicle: Pick<Vehicle, "make" | "model" | "color">,
  language: LanguageCode,
): string {
  return `${vehicle.make} ${vehicle.model}, ${colorName(vehicle.color, language)}`;
}
