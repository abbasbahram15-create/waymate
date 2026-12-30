import type { BookingWithContext, Trip } from "@/services/types";

import { firstBookableTrip } from "./driver-profile-screen";
import { tripBookability } from "./trip-details-screen";
import { upcomingRides } from "./upcoming-strip";

function trip(over: Partial<Trip> = {}): Trip {
  return {
    id: "t1",
    driverId: "d1",
    date: "2026-12-15",
    departureTime: "07:30",
    flexMinutes: 0,
    from: { label: "A", location: { latitude: 0, longitude: 0 } },
    to: { label: "B", location: { latitude: 0, longitude: 0 } },
    seatsTotal: 4,
    seatsBooked: 1,
    status: "scheduled",
    createdAt: "2026-12-10T00:00:00.000Z",
    ...over,
  };
}

const booking = (
  status: BookingWithContext["booking"]["status"],
  t: Trip,
): BookingWithContext =>
  ({ booking: { id: `b-${t.id}`, status }, trip: t }) as BookingWithContext;

describe("tripBookability", () => {
  const today = "2026-12-14";
  it("lets a rider book a trip with free seats", () => {
    expect(tripBookability(trip(), undefined, "me", today)).toBe("bookable");
  });
  it("explains why not", () => {
    expect(
      tripBookability(trip({ seatsBooked: 4 }), undefined, "me", today),
    ).toBe("full");
    expect(
      tripBookability(trip({ status: "cancelled" }), undefined, "me", today),
    ).toBe("cancelled");
    expect(
      tripBookability(trip({ status: "in_progress" }), undefined, "me", today),
    ).toBe("started");
    expect(
      tripBookability(trip({ date: "2026-12-13" }), undefined, "me", today),
    ).toBe("completed");
    expect(
      tripBookability(trip({ driverId: "me" }), undefined, "me", today),
    ).toBe("mine");
    expect(
      tripBookability(trip(), booking("requested", trip()), "me", today),
    ).toBe("booked");
  });
});

describe("firstBookableTrip", () => {
  it("skips full and cancelled trips", () => {
    const trips = [
      trip({ id: "full", seatsBooked: 4 }),
      trip({ id: "gone", status: "cancelled" }),
      trip({ id: "ok" }),
    ];
    expect(firstBookableTrip(trips)?.id).toBe("ok");
    expect(firstBookableTrip([trips[0]])).toBeNull();
  });
});

describe("upcomingRides", () => {
  it("keeps requested and confirmed rides that are still ahead, soonest first", () => {
    const late = trip({ id: "late", date: "2026-12-16" });
    const soon = trip({
      id: "soon",
      date: "2026-12-15",
      departureTime: "06:00",
    });
    const old = trip({ id: "old", date: "2026-12-10" });
    const list = upcomingRides(
      [
        booking("confirmed", late),
        booking("requested", soon),
        booking("confirmed", old),
        booking("declined", soon),
        booking("cancelled", soon),
      ],
      "2026-12-14",
    );
    expect(list.map((b) => b.trip.id)).toEqual(["soon", "late"]);
  });
});
