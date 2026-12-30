import type { LanguageCode, PublicProfile } from "@/services/types";
import { firstName } from "@/utils/privacy";

/** The name in the reader's script when the person gave one, else the name as typed. */
export function personName(
  profile: Pick<PublicProfile, "displayName" | "altNames">,
  language: LanguageCode,
): string {
  return profile.altNames?.[language] ?? profile.displayName;
}

/** First name only, for riders on a trip (other riders never see full names). */
export function personFirstName(
  profile: Pick<PublicProfile, "displayName" | "altNames">,
  language: LanguageCode,
): string {
  return firstName(personName(profile, language));
}
