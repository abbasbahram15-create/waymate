import {
  advance,
  carErrors,
  goBack,
  initialSetup,
  isStepValid,
  normalizePlate,
  toProfileInput,
  type SetupState,
} from "./setup-state";

const NOW = new Date("2026-12-14T09:00:00Z");
const car: Partial<SetupState> = {
  make: "Kia",
  model: "Cerato",
  color: "white",
  year: "2019",
  province: "بغداد",
  plateNumber: "12345",
  seats: 4,
};
const home = { latitude: 33.3, longitude: 44.4 };
const docs = {
  driving_license: "a",
  taxi_permit: "b",
  vehicle_registration: "c",
};

describe("normalizePlate", () => {
  it("turns Arabic-Indic digits into ASCII", () => {
    expect(normalizePlate("بغداد", "١٢٣٤٥")).toBe("بغداد 12345");
  });
  it("accepts Extended Arabic-Indic digits, spaces and dashes", () => {
    expect(normalizePlate("البصرة", "۱۲ ۳-۴")).toBe("البصرة 1234");
  });
});

describe("setup steps", () => {
  it("does not move on an empty car step", () => {
    const state = initialSetup();
    expect(advance(state, NOW)).toBe(state);
  });

  it("moves forward once the car is complete", () => {
    const state = advance({ ...initialSetup(), ...car }, NOW);
    expect(state.step).toBe(1);
  });

  it("needs a home base on step 2 but not a work base", () => {
    const base = { ...initialSetup(), ...car, step: 1 as const };
    expect(advance(base, NOW).step).toBe(1);
    expect(advance({ ...base, home }, NOW).step).toBe(2);
  });

  it("needs the three required documents on step 3", () => {
    const base = { ...initialSetup(), ...car, home, step: 2 as const };
    expect(advance(base, NOW).step).toBe(2);
    expect(advance({ ...base, docs: { driving_license: "a" } }, NOW).step).toBe(
      2,
    );
    expect(advance({ ...base, docs }, NOW).step).toBe(3);
  });

  it("never goes past the review step or before the first", () => {
    const last = { ...initialSetup(), ...car, home, docs, step: 3 as const };
    expect(advance(last, NOW)).toBe(last);
    expect(goBack(initialSetup()).step).toBe(0);
    expect(goBack(last).step).toBe(2);
  });

  it("validates the review step as everything together", () => {
    expect(
      isStepValid(3, { ...initialSetup(), ...car, home, docs, step: 3 }, NOW),
    ).toBe(true);
    expect(
      isStepValid(3, { ...initialSetup(), ...car, docs, step: 3 }, NOW),
    ).toBe(false);
  });
});

describe("carErrors", () => {
  it("flags year out of range, seats 7 and a plate without digits", () => {
    const errors = carErrors(
      { ...initialSetup(), ...car, year: "1980", seats: 7, plateNumber: "abc" },
      NOW,
    );
    expect(errors).toEqual(expect.arrayContaining(["year", "seats", "plate"]));
  });
  it("accepts a model year of next year and Arabic-Indic digits", () => {
    expect(
      carErrors(
        { ...initialSetup(), ...car, year: "٢٠٢٧", plateNumber: "٤٥٦" },
        NOW,
      ),
    ).toEqual([]);
  });
});

describe("toProfileInput", () => {
  it("builds the backend input with the normalised plate and colour hex", () => {
    const input = toProfileInput(
      {
        ...initialSetup(),
        ...car,
        plateNumber: "١٢٣٤٥",
        home,
        work: { latitude: 33.4, longitude: 44.3 },
      },
      NOW,
    );
    expect(input?.vehicle.plate).toBe("بغداد 12345");
    expect(input?.vehicle.colorHex).toBe("#F4F4F2");
    expect(input?.vehicle.year).toBe(2019);
    expect(input?.bases.map((b) => b.kind)).toEqual(["home", "work"]);
  });
  it("is null while the home base is missing", () => {
    expect(toProfileInput({ ...initialSetup(), ...car }, NOW)).toBeNull();
  });
});
