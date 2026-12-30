import { ServiceError } from "@/services/contracts";

import {
  addTrustedContact,
  clearTrustedContacts,
  loadTrustedContacts,
  MAX_TRUSTED_CONTACTS,
  removeTrustedContact,
  saveTrustedContacts,
  type TrustedContact,
} from "./trusted-contacts";

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    mockStore.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    mockStore.delete(k);
  }),
}));

const contact = (n: number): TrustedContact => ({
  id: `c${n}`,
  name: `Person ${n}`,
  phone: `+96477012345${String(n).padStart(2, "0")}`,
});

beforeEach(() => mockStore.clear());

describe("trusted contacts", () => {
  it("rejects a sixth contact with invalid_input", async () => {
    const six = [1, 2, 3, 4, 5, 6].map(contact);
    await expect(saveTrustedContacts(six)).rejects.toMatchObject({
      code: "invalid_input",
    });
    await expect(saveTrustedContacts(six)).rejects.toBeInstanceOf(ServiceError);
    expect(await loadTrustedContacts()).toEqual([]);
  });

  it("saves up to five and loads them back", async () => {
    const five = [1, 2, 3, 4, 5].map(contact);
    await saveTrustedContacts(five);
    expect(await loadTrustedContacts()).toEqual(five);
    expect(MAX_TRUSTED_CONTACTS).toBe(5);
  });

  it("normalises phones typed in Arabic digits and cleans names", async () => {
    const saved = await addTrustedContact({
      name: "  Sara‮  ",
      phone: "٠٧٧٠ ١٢٣ ٤٥٦٧",
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: "Sara", phone: "+9647701234567" });
  });

  it("rejects bad names, bad phones and duplicates", async () => {
    await expect(
      addTrustedContact({ name: "A", phone: "0770 123 4567" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await expect(
      addTrustedContact({ name: "Sara", phone: "12345" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
    await addTrustedContact({ name: "Sara", phone: "0770 123 4567" });
    await expect(
      addTrustedContact({ name: "Sara 2", phone: "+964 770 123 4567" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("removes and clears", async () => {
    const saved = await saveTrustedContacts([contact(1), contact(2)]);
    expect(await removeTrustedContact(saved[0].id)).toHaveLength(1);
    await clearTrustedContacts();
    expect(await loadTrustedContacts()).toEqual([]);
  });

  it("survives a damaged stored value", async () => {
    mockStore.set("axiaway.trusted-contacts", "{not json");
    expect(await loadTrustedContacts()).toEqual([]);
  });
});
