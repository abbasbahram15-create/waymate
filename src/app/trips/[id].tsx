import { useLocalSearchParams } from "expo-router";

import { TripDetailsScreen } from "@/features/rides/rider/trip-details-screen";
import { InvalidIdScreen } from "@/features/rides/shared/invalid-id-screen";
import { idParam } from "@/utils/id-param";

export default function Route() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = idParam(params.id);
  if (!id) return <InvalidIdScreen />;
  return <TripDetailsScreen tripId={id} />;
}
