import {
  activeFilterCount,
  defaultFilters,
  NEARBY_RADIUS_M,
  toNearbyQuery,
} from "./filters";

describe("defaultFilters", () => {
  it("uses the Baghdad date: 22:30 UTC on Dec 5 is already Dec 6 there, so tomorrow is Dec 7", () => {
    expect(defaultFilters(new Date("2026-12-05T22:30:00Z")).day).toBe(
      "2026-12-07",
    );
  });

  it("is still the same Baghdad day just before midnight there", () => {
    expect(defaultFilters(new Date("2026-12-05T20:59:00Z")).day).toBe(
      "2026-12-06",
    );
  });

  it("starts with any time, one seat, verified only, near me", () => {
    expect(defaultFilters(new Date("2026-12-05T10:00:00Z"))).toEqual({
      day: "2026-12-06",
      timeOfDay: "any",
      minSeats: 1,
      verifiedOnly: true,
      near: "current",
    });
  });
});

describe("toNearbyQuery", () => {
  it("maps every field and uses a 5 km radius", () => {
    const center = { latitude: 33.3, longitude: 44.4 };
    const query = toNearbyQuery(
      {
        day: "2026-12-08",
        timeOfDay: "evening",
        minSeats: 3,
        verifiedOnly: false,
        near: "home",
      },
      center,
    );
    expect(NEARBY_RADIUS_M).toBe(5000);
    expect(query).toEqual({
      center,
      radiusM: 5000,
      date: "2026-12-08",
      timeOfDay: "evening",
      minSeats: 3,
      verifiedOnly: false,
    });
  });
});

describe("activeFilterCount", () => {
  const now = new Date("2026-12-05T10:00:00Z");
  it("is zero for the defaults and counts each change", () => {
    const base = defaultFilters(now);
    expect(activeFilterCount(base, now)).toBe(0);
    expect(activeFilterCount({ ...base, near: "home" }, now)).toBe(0);
    expect(
      activeFilterCount(
        {
          ...base,
          day: "2026-12-09",
          timeOfDay: "morning",
          minSeats: 2,
          verifiedOnly: false,
        },
        now,
      ),
    ).toBe(4);
  });
});
