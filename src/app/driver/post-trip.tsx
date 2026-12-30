import { useLocalSearchParams } from "expo-router";

import { PostTripScreen } from "@/features/rides/driver/post-trip-screen";

export default function PostTripRoute() {
  const { template } = useLocalSearchParams<{ template?: string }>();
  return <PostTripScreen template={template} />;
}
