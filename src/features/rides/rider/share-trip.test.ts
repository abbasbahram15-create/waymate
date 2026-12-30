import { createFormat } from "@/i18n/format";
import type { BookingWithContext } from "@/services/types";

import { shareTripText } from "./share-trip";

const fmt = createFormat("en", "auto");

function context(
  status: BookingWithContext["booking"]["status"],
  plate?: string,
): BookingWithContext {
  return {
    booking: {
      id: "b1",
      tripId: "t1",
      driverId: "d1",
      riderId: "me",
      seats: 1,
      pickup: {
        label: "Karrada, near the pharmacy",
        location: { latitude: 33.3, longitude: 44.4 },
      },
      status,
      createdAt: "2026-12-05T10:00:00.000Z",
      updatedAt: "2026-12-05T10:00:00.000Z",
    },
    trip: {
      id: "t1",
      driverId: "d1",
      date: "2026-12-06",
      departureTime: "07:30",
      flexMinutes: 10,
      from: { label: "Karrada", location: { latitude: 33.3, longitude: 44.4 } },
      to: { label: "Mansour", location: { latitude: 33.32, longitude: 44.35 } },
      seatsTotal: 4,
      seatsBooked: 1,
      status: "scheduled",
      createdAt: "2026-12-04T10:00:00.000Z",
    },
    driver: {
      userId: "d1",
      profile: {
        id: "d1",
        displayName: "Ahmed Kareem",
        avatarColor: "#1F4FD8",
        rating: 4.8,
        ratingCount: 120,
        isDriver: true,
        driverVerified: true,
        memberSince: "2025-01-01T00:00:00.000Z",
        languages: ["ar"],
        reputation: 10,
      },
      vehicle: {
        make: "Kia",
        model: "Cerato",
        color: "White",
        plateMasked: "Baghdad ••••23",
        plate,
        seats: 4,
        hasAirConditioning: true,
      },
      bases: [],
      verification: "verified",
      completedTrips: 100,
      reliability: 0.97,
      preferences: { smokingAllowed: false, luggageOk: true },
    },
    rider: {
      ...({} as BookingWithContext["rider"]),
      id: "me",
      displayName: "Noor",
    },
  };
}

describe("shareTripText", () => {
  it("includes the full plate when the booking is confirmed", () => {
    const text = shareTripText(context("confirmed", "Baghdad 41523"), fmt);
    expect(text).toContain("Ahmed Kareem");
    expect(text).toContain("Kia Cerato");
    expect(text).toContain("Baghdad 41523");
    expect(text).toContain("Karrada, near the pharmacy");
    expect(text).toContain("6 Dec");
    expect(text).toContain("7:30");
  });

  it("leaves the plate out while the request is waiting", () => {
    const text = shareTripText(context("requested", "Baghdad 41523"), fmt);
    expect(text).not.toContain("41523");
    expect(text).not.toContain("Plate");
  });

  it("leaves the plate out when the backend did not send it", () => {
    expect(shareTripText(context("confirmed"), fmt)).not.toContain("Plate");
  });

  it("never contains a phone number", () => {
    const text = shareTripText(context("confirmed", "Baghdad 41523"), fmt);
    expect(text).not.toMatch(/\+?964|\b07\d{2}[\s-]?\d{3}/);
  });

  it("is written in the formatter language", () => {
    const text = shareTripText(
      context("confirmed", "Baghdad 41523"),
      createFormat("ar", "auto"),
    );
    expect(text).toContain("Ahmed Kareem");
    expect(text).toMatch(/[؀-ۿ]/);
  });
});
