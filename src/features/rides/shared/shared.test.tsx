/** Shared ride components: no price on listings, plate rules, seat dots, area circles. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";

import { i18n } from "@/i18n";
import type {
  DriverBase,
  DriverProfile,
  DriverSummary,
  Trip,
  Vehicle,
} from "@/services/types";
import { useSettingsStore } from "@/stores/settings-store";
import { palette } from "@/theme/tokens";

import { areaCircles } from "./area-circles";
import { CarLine } from "./car-line";
import { DriverCard } from "./driver-card";
import { SeatDots } from "./seat-dots";

beforeEach(async () => {
  useSettingsStore.setState({ language: "en", digits: "auto" });
  await act(async () => {
    await i18n.changeLanguage("en");
  });
});

const vehicle: Vehicle = {
  make: "Kia",
  model: "Cerato",
  color: "White",
  plateMasked: "Baghdad ••••23",
  seats: 4,
  hasAirConditioning: true,
};

const bases: DriverBase[] = [
  {
    kind: "home",
    areaName: "Karrada",
    approxCenter: { latitude: 33.31, longitude: 44.43 },
    approxRadiusM: 600,
  },
  {
    kind: "work",
    areaName: "Mansour",
    approxCenter: { latitude: 33.32, longitude: 44.35 },
    approxRadiusM: 500,
  },
];

const trip: Trip = {
  id: "t1",
  driverId: "d1",
  date: "2026-12-15",
  departureTime: "07:30",
  flexMinutes: 10,
  from: { label: "Karrada", location: bases[0].approxCenter },
  to: { label: "Mansour", location: bases[1].approxCenter },
  seatsTotal: 4,
  seatsBooked: 2,
  status: "scheduled",
  createdAt: "2026-12-10T10:00:00.000Z",
};

const driver: DriverProfile = {
  userId: "d1",
  profile: {
    id: "d1",
    displayName: "Ahmed Kareem",
    altNames: { ar: "أحمد كريم" },
    avatarColor: "#1F4FD8",
    rating: 4.8,
    ratingCount: 126,
    isDriver: true,
    driverVerified: true,
    memberSince: "2025-01-01T00:00:00.000Z",
    languages: ["ar"],
    reputation: 5,
  },
  vehicle,
  bases,
  verification: "verified",
  completedTrips: 100,
  reliability: 0.97,
  preferences: { smokingAllowed: false, luggageOk: true },
};

const summary: DriverSummary = {
  driver,
  distanceM: 1240,
  nearestBase: "home",
  nextTrips: [trip],
};

describe("DriverCard", () => {
  it('shows "agree in chat" and never a currency amount', async () => {
    await render(<DriverCard summary={summary} onPress={jest.fn()} />);
    expect(screen.getByText("Price: agree in chat")).toBeTruthy();
    expect(screen.queryByText(/IQD|\$|USD/)).toBeNull();
    expect(screen.getByText("Ahmed Kareem")).toBeTruthy();
    expect(screen.getByText("2 seats left")).toBeTruthy();
    expect(screen.getByText(/Home area: Karrada/)).toBeTruthy();
  });

  it("uses the name in the reader script", async () => {
    await act(async () => {
      await i18n.changeLanguage("ar");
    });
    useSettingsStore.setState({ language: "ar" });
    await render(<DriverCard summary={summary} onPress={jest.fn()} />);
    expect(screen.getByText("أحمد كريم")).toBeTruthy();
  });

  it("is a button on phones", async () => {
    await render(<DriverCard summary={summary} onPress={jest.fn()} />);
    expect(screen.getByRole("button", { name: /Ahmed Kareem/ })).toBeTruthy();
  });

  it("is a link on web: its trips are buttons, and a web button may not hold buttons", async () => {
    const os = jest.replaceProperty(Platform, "OS", "web");
    try {
      const onPress = jest.fn();
      const onTripPress = jest.fn();
      await render(
        <DriverCard
          summary={summary}
          onPress={onPress}
          onTripPress={onTripPress}
        />,
      );
      const card = screen.getByLabelText(/^Ahmed Kareem, .*Cerato/);
      expect(card.props.role).toBe("link");
      await fireEvent.press(card);
      expect(onPress).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByLabelText(/Mansour, 2 seats left$/));
      expect(onTripPress).toHaveBeenCalledWith("t1");
    } finally {
      os.restore();
    }
  });
});

describe("CarLine", () => {
  it("shows the masked plate until the full one is sent", async () => {
    await render(<CarLine vehicle={vehicle} showPlate />);
    expect(screen.getByText(/••••23/)).toBeTruthy();
    expect(screen.queryByText(/41523/)).toBeNull();
  });

  it("shows the full plate when the backend sent it", async () => {
    await render(
      <CarLine vehicle={{ ...vehicle, plate: "Baghdad 41523" }} showPlate />,
    );
    expect(screen.getByText(/41523/)).toBeTruthy();
  });

  it("hides the plate line by default", async () => {
    await render(<CarLine vehicle={vehicle} />);
    expect(screen.queryByText(/Plate/)).toBeNull();
  });
});

describe("SeatDots", () => {
  it("says how many seats are left", async () => {
    await render(<SeatDots total={4} booked={3} />);
    expect(screen.getByLabelText("1 seat left")).toBeTruthy();
  });

  it("says full when nothing is left", async () => {
    await render(<SeatDots total={3} booked={3} />);
    expect(screen.getByLabelText("Full")).toBeTruthy();
  });
});

describe("areaCircles", () => {
  it("draws home in lapis and work in saffron, with the approximate centre and radius", () => {
    const circles = areaCircles(bases, palette.light, { idPrefix: "d1" });
    expect(circles.map((c) => c.id)).toEqual(["d1-home", "d1-work"]);
    expect(circles[0].center).toEqual(bases[0].approxCenter);
    expect(circles[0].radiusM).toBe(600);
    expect(circles[0].strokeColor).toContain("31, 79, 216");
    expect(circles[1].strokeColor).toContain("242, 167, 27");
  });

  it("is stronger when emphasised and fainter when another driver is selected", () => {
    const [strong] = areaCircles(bases, palette.light, { emphasis: "strong" });
    const [faint] = areaCircles(bases, palette.light, { emphasis: "faint" });
    expect(strong.strokeWidth).toBeGreaterThan(faint.strokeWidth ?? 0);
  });
});
