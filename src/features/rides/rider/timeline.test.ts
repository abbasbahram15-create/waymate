import { isOnTheRoad, timelineStep } from "./timeline";

describe("timelineStep", () => {
  it("maps the booking status", () => {
    expect(timelineStep({ status: "requested" })).toBe(0);
    expect(timelineStep({ status: "confirmed" })).toBe(1);
    expect(timelineStep({ status: "completed" })).toBe(4);
    expect(timelineStep({ status: "declined" })).toBe("declined");
    expect(timelineStep({ status: "cancelled" })).toBe("cancelled");
    expect(timelineStep({ status: "no_show" })).toBe("cancelled");
  });

  it("follows the live phase of a confirmed booking", () => {
    const confirmed = { status: "confirmed" } as const;
    expect(timelineStep(confirmed, { phase: "not_started" })).toBe(1);
    expect(timelineStep(confirmed, { phase: "driver_en_route" })).toBe(2);
    expect(timelineStep(confirmed, { phase: "arrived_at_pickup" })).toBe(2);
    expect(timelineStep(confirmed, { phase: "on_board" })).toBe(3);
    expect(timelineStep(confirmed, { phase: "completed" })).toBe(4);
  });

  it("knows a pickup from the booking itself when there is no live state", () => {
    expect(
      timelineStep({
        status: "confirmed",
        pickedUpAt: "2026-12-06T04:40:00.000Z",
      }),
    ).toBe(3);
  });

  it("ignores a live phase for a booking that is not confirmed", () => {
    expect(timelineStep({ status: "requested" }, { phase: "on_board" })).toBe(
      0,
    );
    expect(
      timelineStep({ status: "cancelled" }, { phase: "driver_en_route" }),
    ).toBe("cancelled");
  });

  it("flags the on-board step", () => {
    expect(isOnTheRoad(3)).toBe(true);
    expect(isOnTheRoad(2)).toBe(false);
    expect(isOnTheRoad("cancelled")).toBe(false);
  });
});
