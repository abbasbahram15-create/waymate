/** Where a booking is on its timeline (SPEC §5.5): Requested → Confirmed → Driver on the way → Picked up → Completed. */
import type { Booking, LiveTripState } from "@/services/types";

export type TimelineStep = 0 | 1 | 2 | 3 | 4 | "cancelled" | "declined";

export const TIMELINE_STEPS = [
  "requested",
  "confirmed",
  "enRoute",
  "pickedUp",
  "completed",
] as const;
export type TimelineKey = (typeof TIMELINE_STEPS)[number];

/** `live` only matters for a confirmed booking on the day of travel. */
export function timelineStep(
  booking: Pick<Booking, "status" | "pickedUpAt">,
  live?: Pick<LiveTripState, "phase"> | null,
): TimelineStep {
  switch (booking.status) {
    case "requested":
      return 0;
    case "declined":
      return "declined";
    case "cancelled":
    case "no_show":
      return "cancelled";
    case "completed":
      return 4;
    case "confirmed": {
      const phase = live?.phase;
      if (phase === "completed") return 4;
      if (phase === "on_board" || booking.pickedUpAt) return 3;
      if (phase === "driver_en_route" || phase === "arrived_at_pickup")
        return 2;
      return 1;
    }
  }
}

/** True once the trip is under way, so the rider can no longer cancel from the app. */
export function isOnTheRoad(step: TimelineStep): boolean {
  return step === 3;
}
