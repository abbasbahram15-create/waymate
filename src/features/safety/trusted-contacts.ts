/**
 * Trusted contacts (SPEC §5.8): up to 5 people the user can send a trip to. Stored only on this device:
 * SecureStore on phones, AsyncStorage on web (the web build is a demo preview).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { ServiceError } from "@/services/contracts";
import { newId } from "@/utils/id";
import { sanitizeText, normalizeIraqiPhone } from "@/utils/validation";

export const MAX_TRUSTED_CONTACTS = 5;
export const TRUSTED_CONTACTS_KEY = "axiaway.trusted-contacts";
const NAME_MIN = 2;
const NAME_MAX = 40;

export interface TrustedContact {
  id: string;
  name: string;
  /** E.164, "+9647XXXXXXXXX". */
  phone: string;
}

async function readRaw(): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(TRUSTED_CONTACTS_KEY);
  return (await SecureStore.getItemAsync(TRUSTED_CONTACTS_KEY)) ?? null;
}

async function writeRaw(value: string | null): Promise<void> {
  if (Platform.OS === "web") {
    if (value === null) await AsyncStorage.removeItem(TRUSTED_CONTACTS_KEY);
    else await AsyncStorage.setItem(TRUSTED_CONTACTS_KEY, value);
    return;
  }
  if (value === null) await SecureStore.deleteItemAsync(TRUSTED_CONTACTS_KEY);
  else await SecureStore.setItemAsync(TRUSTED_CONTACTS_KEY, value);
}

function isContact(value: unknown): value is TrustedContact {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    typeof c.name === "string" &&
    typeof c.phone === "string"
  );
}

/** The saved contacts (empty when none, or when the stored value is damaged). */
export async function loadTrustedContacts(): Promise<TrustedContact[]> {
  try {
    const raw = await readRaw();
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(isContact).slice(0, MAX_TRUSTED_CONTACTS)
      : [];
  } catch {
    return [];
  }
}

/** Validates (name 2–40, Iraqi mobile number, at most 5, no duplicates) and saves the whole list. */
export async function saveTrustedContacts(
  list: readonly TrustedContact[],
): Promise<TrustedContact[]> {
  if (list.length > MAX_TRUSTED_CONTACTS)
    throw new ServiceError("invalid_input", "too_many_contacts");
  const clean: TrustedContact[] = [];
  for (const item of list) {
    const name = sanitizeText(item.name, NAME_MAX);
    const phone = normalizeIraqiPhone(item.phone);
    if (name.length < NAME_MIN || !phone)
      throw new ServiceError("invalid_input", "bad_contact");
    if (clean.some((c) => c.phone === phone))
      throw new ServiceError("invalid_input", "duplicate_contact");
    clean.push({ id: item.id, name, phone });
  }
  await writeRaw(clean.length ? JSON.stringify(clean) : null);
  return clean;
}

/** Adds one contact to the saved list. */
export async function addTrustedContact(input: {
  name: string;
  phone: string;
}): Promise<TrustedContact[]> {
  const current = await loadTrustedContacts();
  return saveTrustedContacts([
    ...current,
    { id: newId("tc"), name: input.name, phone: input.phone },
  ]);
}

export async function removeTrustedContact(
  id: string,
): Promise<TrustedContact[]> {
  const current = await loadTrustedContacts();
  return saveTrustedContacts(current.filter((c) => c.id !== id));
}

/** Wipes the list (delete account, demo reset). */
export async function clearTrustedContacts(): Promise<void> {
  await writeRaw(null);
}
