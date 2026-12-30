import type { TripForm } from "./post-trip-form";
import {
  departureOptions,
  emptyTripForm,
  nearestOption,
  templates,
  toNewTrip,
  validateTripForm,
} from "./post-trip-form";

// 2026-12-14 07:07 in Baghdad
const NOW = new Date("2026-12-14T04:07:00Z");
const spot = (latitude: number) => ({
  label: "x",
  location: { latitude, longitude: 44.4 },
});

function valid(patch: Partial<TripForm> = {}): TripForm {
  return {
    ...emptyTripForm(NOW, 4),
    departureTime: "07:30",
    from: spot(33.3),
    to: spot(33.4),
    ...patch,
  };
}

describe("validateTripForm", () => {
  it("accepts tomorrow with times, places and seats", () => {
    expect(validateTripForm(valid(), 4, NOW)).toEqual({});
  });
  it("rejects a date 8 days ahead and accepts 7", () => {
    expect(
      validateTripForm(valid({ date: "2026-12-22" }), 4, NOW).date,
    ).toBeDefined();
    expect(
      validateTripForm(valid({ date: "2026-12-21" }), 4, NOW).date,
    ).toBeUndefined();
  });
  it("rejects yesterday", () => {
    expect(
      validateTripForm(valid({ date: "2026-12-13" }), 4, NOW).date,
    ).toBeDefined();
  });
  it("rejects more seats than the car has", () => {
    expect(
      validateTripForm(valid({ seatsTotal: 5 }), 4, NOW).seats,
    ).toBeDefined();
    expect(
      validateTripForm(valid({ seatsTotal: 0 }), 4, NOW).seats,
    ).toBeDefined();
  });
  it("rejects a time in the past for today only", () => {
    expect(
      validateTripForm(
        valid({ date: "2026-12-14", departureTime: "07:00" }),
        4,
        NOW,
      ).time,
    ).toBeDefined();
    expect(
      validateTripForm(
        valid({ date: "2026-12-14", departureTime: "07:15" }),
        4,
        NOW,
      ).time,
    ).toBeUndefined();
    expect(
      validateTripForm(valid({ departureTime: "06:00" }), 4, NOW).time,
    ).toBeUndefined();
  });
  it("needs a time, a start and a destination, and they cannot be the same spot", () => {
    const errors = validateTripForm(
      valid({ departureTime: null, from: null, to: null }),
      4,
      NOW,
    );
    expect(Object.keys(errors).sort()).toEqual(["from", "time", "to"]);
    expect(
      validateTripForm(valid({ to: spot(33.3) }), 4, NOW).to,
    ).toBeDefined();
  });
});

describe("departureOptions", () => {
  it("starts at the next quarter hour today", () => {
    expect(departureOptions("2026-12-14", NOW)[0]).toBe("07:15");
  });
  it("moves to the following quarter when exactly on one", () => {
    expect(
      departureOptions("2026-12-14", new Date("2026-12-14T04:15:00Z"))[0],
    ).toBe("07:30");
  });
  it("lists the whole day in 15 minute steps for other days", () => {
    const options = departureOptions("2026-12-15", NOW);
    expect(options).toHaveLength(96);
    expect(options[0]).toBe("00:00");
    expect(options[95]).toBe("23:45");
  });
  it("is empty late in the evening for today", () => {
    expect(
      departureOptions("2026-12-14", new Date("2026-12-14T20:50:00Z")),
    ).toEqual([]);
  });
  it("uses the Baghdad date at 22:00 UTC (already tomorrow there)", () => {
    expect(
      departureOptions("2026-12-15", new Date("2026-12-14T22:07:00Z"))[0],
    ).toBe("01:15");
  });
});

describe("nearestOption", () => {
  it("picks the first option at or after the wanted time", () => {
    expect(nearestOption(["07:15", "07:30", "07:45"], "07:20")).toBe("07:30");
    expect(nearestOption(["07:15"], "09:00")).toBe("07:15");
  });
});

describe("templates", () => {
  const profile = {
    vehicle: { seats: 6 },
    bases: [
      {
        kind: "home" as const,
        areaName: "Karrada",
        approxCenter: { latitude: 33.3, longitude: 44.4 },
        approxRadiusM: 700,
      },
      {
        kind: "work" as const,
        areaName: "Mansour",
        approxCenter: { latitude: 33.32, longitude: 44.35 },
        approxRadiusM: 700,
      },
    ],
  };
  it("morning: tomorrow 07:30 from home to work, Sunday to Thursday", () => {
    const form = templates.morningFromHome(profile as never, NOW);
    expect(form).toMatchObject({
      date: "2026-12-15",
      departureTime: "07:30",
      repeatWeekdays: [0, 1, 2, 3, 4],
      seatsTotal: 4,
    });
    expect(form?.from?.label).toBe("Karrada");
    expect(form?.to?.baseKind).toBe("work");
  });
  it("evening: from work to home at 16:30", () => {
    const form = templates.eveningFromWork(profile as never, NOW);
    expect(form?.departureTime).toBe("16:30");
    expect(form?.from?.label).toBe("Mansour");
  });
  it("is null without a work base", () => {
    expect(
      templates.morningFromHome(
        { ...profile, bases: profile.bases.slice(0, 1) } as never,
        NOW,
      ),
    ).toBeNull();
  });
});

describe("toNewTrip", () => {
  it("drops an empty note and empty repeat", () => {
    const input = toNewTrip(valid({ note: "  " }));
    expect(input?.note).toBeUndefined();
    expect(input?.repeatWeekdays).toBeUndefined();
  });
});
