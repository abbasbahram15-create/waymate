import { useLocalSearchParams } from "expo-router";

import { BookingStatusScreen } from "@/features/rides/rider/booking-status-screen";
import { InvalidIdScreen } from "@/features/rides/shared/invalid-id-screen";
import { idParam } from "@/utils/id-param";

export default function Route() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = idParam(params.id);
  if (!id) return <InvalidIdScreen />;
  return <BookingStatusScreen bookingId={id} />;
}
