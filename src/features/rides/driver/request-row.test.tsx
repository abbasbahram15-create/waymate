/** RequestRow: Accept is off when the trip can't fit the rider, Decline always works. */
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { ToastProvider } from "@/components/ui";
import { i18n } from "@/i18n";
import { clearTestClients, queryWrapper } from "@/services/queries/testing";
import type { BookingWithContext } from "@/services/types";
import { useSettingsStore } from "@/stores/settings-store";

import { nearestBaseDistanceM, RequestRow } from "./request-row";

const mockRespond = jest.fn();
jest.mock("@/services/queries", () => ({
  ...jest.requireActual("@/services/queries"),
  useRespondToBooking: () => ({
    mutate: mockRespond,
    isPending: false,
    variables: undefined,
  }),
}));

beforeEach(async () => {
  mockRespond.mockReset();
  useSettingsStore.setState({ language: "en", digits: "auto" });
  await act(async () => {
    await i18n.changeLanguage("en");
  });
});
afterEach(clearTestClients);

function item(seats: number, seatsBooked: number): BookingWithContext {
  return {
    booking: {
      id: "bk1",
      tripId: "t1",
      driverId: "d",
      riderId: "r",
      seats,
      pickup: {
        label: "Karrada",
        location: { latitude: 33.3, longitude: 44.4 },
      },
      status: "requested",
      createdAt: "2026-12-14T08:00:00Z",
      updatedAt: "2026-12-14T08:00:00Z",
    },
    trip: {
      id: "t1",
      driverId: "d",
      date: "2026-12-15",
      departureTime: "07:30",
      flexMinutes: 10,
      from: { label: "A", location: { latitude: 33.3, longitude: 44.4 } },
      to: { label: "B", location: { latitude: 33.4, longitude: 44.4 } },
      seatsTotal: 4,
      seatsBooked,
      status: "scheduled",
      createdAt: "2026-12-14T08:00:00Z",
    },
    driver: { bases: [] } as unknown as BookingWithContext["driver"],
    rider: {
      id: "r",
      displayName: "Hawre",
      avatarColor: "#123456",
      isDriver: false,
      rating: 4.5,
      ratingCount: 8,
    } as BookingWithContext["rider"],
  };
}

async function show(value: BookingWithContext) {
  const { wrapper: Query } = queryWrapper();
  await render(
    <Query>
      <ToastProvider>
        <RequestRow item={value} testID="req" />
      </ToastProvider>
    </Query>,
  );
}

describe("RequestRow", () => {
  it("shows the distance from the nearest base, rounded up to 100 m, and the rider rating", async () => {
    const value = item(1, 0);
    value.driver = {
      bases: [
        {
          kind: "home",
          areaName: "X",
          approxCenter: { latitude: 33.31, longitude: 44.4 },
          approxRadiusM: 500,
        },
      ],
    } as unknown as BookingWithContext["driver"];
    expect(nearestBaseDistanceM(value)).toBeGreaterThan(1000);
    await show(value);
    expect(screen.getByText(/from your base/)).toBeTruthy();
    expect(screen.getByLabelText(/4\.5/)).toBeTruthy();
  });

  it("has no distance when the driver has no base", () => {
    expect(nearestBaseDistanceM(item(1, 0))).toBeNull();
  });

  it("accepts and declines when the seats fit", async () => {
    await show(item(1, 2));
    await fireEvent.press(screen.getByTestId("req-accept"));
    expect(mockRespond).toHaveBeenCalledWith(
      { bookingId: "bk1", accept: true },
      expect.anything(),
    );
    await fireEvent.press(screen.getByTestId("req-decline"));
    expect(mockRespond).toHaveBeenLastCalledWith(
      { bookingId: "bk1", accept: false },
      expect.anything(),
    );
  });

  it("disables Accept when the trip is full but still declines", async () => {
    await show(item(1, 4));
    expect(
      screen.getByText("This trip is full. You can only decline."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId("req-accept"));
    expect(mockRespond).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("req-decline"));
    expect(mockRespond).toHaveBeenCalledTimes(1);
  });

  it("disables Accept when the rider wants more seats than are left", async () => {
    await show(item(3, 2));
    expect(
      screen.getByText("Only 2 seats left. You can only decline."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId("req-accept"));
    expect(mockRespond).not.toHaveBeenCalled();
  });
});
