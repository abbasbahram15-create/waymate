import { useLocalSearchParams } from "expo-router";

import { BookScreen } from "@/features/rides/rider/book-screen";
import { InvalidIdScreen } from "@/features/rides/shared/invalid-id-screen";
import { idParam } from "@/utils/id-param";

export default function Route() {
  const params = useLocalSearchParams<{ tripId?: string | string[] }>();
  const id = idParam(params.tripId);
  if (!id) return <InvalidIdScreen />;
  return <BookScreen tripId={id} />;
}
