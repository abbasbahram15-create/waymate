/** Static data for the driver setup: common Iraqi taxi models and the plate provinces. */

export interface CarModel {
  make: string;
  model: string;
}

/** Models seen most often as taxis in Iraq. Brand and model names are not translated. */
export const TAXI_MODELS: readonly CarModel[] = [
  { make: "Kia", model: "Cerato" },
  { make: "Kia", model: "Rio" },
  { make: "Kia", model: "Optima" },
  { make: "Hyundai", model: "Elantra" },
  { make: "Hyundai", model: "Accent" },
  { make: "Hyundai", model: "Sonata" },
  { make: "Toyota", model: "Corolla" },
  { make: "Toyota", model: "Camry" },
  { make: "Toyota", model: "Yaris" },
  { make: "Nissan", model: "Sunny" },
  { make: "Nissan", model: "Sentra" },
  { make: "Chevrolet", model: "Optra" },
  { make: "Chevrolet", model: "Cruze" },
  { make: "Peugeot", model: "301" },
];

export interface PlateProvince {
  /** Translation key under `rides:driver.setup.car.provinces`. */
  key: string;
  /** What is printed on Iraqi plates (Arabic); stored in the plate string. */
  plateName: string;
}

export const PLATE_PROVINCES: readonly PlateProvince[] = [
  { key: "baghdad", plateName: "بغداد" },
  { key: "basra", plateName: "البصرة" },
  { key: "nineveh", plateName: "نينوى" },
  { key: "erbil", plateName: "أربيل" },
  { key: "sulaymaniyah", plateName: "السليمانية" },
  { key: "duhok", plateName: "دهوك" },
  { key: "kirkuk", plateName: "كركوك" },
  { key: "anbar", plateName: "الأنبار" },
  { key: "babil", plateName: "بابل" },
  { key: "karbala", plateName: "كربلاء" },
  { key: "najaf", plateName: "النجف" },
  { key: "diyala", plateName: "ديالى" },
  { key: "wasit", plateName: "واسط" },
  { key: "maysan", plateName: "ميسان" },
  { key: "dhiQar", plateName: "ذي قار" },
  { key: "muthanna", plateName: "المثنى" },
  { key: "qadisiyah", plateName: "القادسية" },
  { key: "saladin", plateName: "صلاح الدين" },
] as const;
