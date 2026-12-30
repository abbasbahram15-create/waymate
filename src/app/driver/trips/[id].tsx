import { useLocalSearchParams } from "expo-router";

import { ManageTripScreen } from "@/features/rides/driver/manage-trip-screen";
import { InvalidIdScreen } from "@/features/rides/shared/invalid-id-screen";
import { idParam } from "@/utils/id-param";

export default function DriverTripRoute() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = idParam(params.id);
  if (!id) return <InvalidIdScreen />;
  return <ManageTripScreen tripId={id} />;
}
