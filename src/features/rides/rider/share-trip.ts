/** Text a rider shares with family or friends (SPEC §5.5, §5.8). Never contains a phone number. */
import { i18n } from "@/i18n";
import type { Formatters } from "@/i18n/format";
import type { BookingWithContext } from "@/services/types";

import { personName } from "../shared/person";
import { vehicleName } from "../shared/vehicle";

/** The full plate is included only once the booking is confirmed (or finished). */
export function shareTripText(
  ctx: BookingWithContext,
  fmt: Formatters,
): string {
  const { booking, trip, driver } = ctx;
  const t = i18n.getFixedT(fmt.language, "rides");
  const confirmed =
    booking.status === "confirmed" || booking.status === "completed";
  const lines = [
    t("share.title"),
    t("share.driver", { name: personName(driver.profile, fmt.language) }),
    t("share.car", { car: vehicleName(driver.vehicle, fmt.language) }),
  ];
  if (confirmed && driver.vehicle.plate)
    lines.push(t("share.plate", { plate: fmt.plate(driver.vehicle.plate) }));
  lines.push(
    t("share.pickup", { place: booking.pickup.label }),
    t("share.when", {
      when: fmt.join([
        fmt.dayLabel(trip.date),
        fmt.tripTime(trip.departureTime),
      ]),
    }),
    t("share.footer"),
  );
  return lines.join("\n");
}
