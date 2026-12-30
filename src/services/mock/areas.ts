/**
 * Real neighbourhoods (and a few real road geometries) of the nine largest Iraqi cities, used to seed
 * the demo world near the user. Coordinates were checked against OpenStreetMap (Photon / OSRM).
 * Outside these cities the seed falls back to generic district labels (`system:demo.area.*`).
 */
import type { LatLng, LocalizedText } from '../types';

export interface AreaDef {
  key: string;
  name: LocalizedText & { ar: string; ckb: string };
  location: LatLng;
}

export interface RoadDef {
  key: string;
  name: LocalizedText & { ar: string; ckb: string };
  /** Centre line, start → end. */
  line: LatLng[];
}

export interface CityDef {
  key: string;
  name: LocalizedText & { ar: string; ckb: string };
  center: LatLng;
  /** Province name as written on licence plates. */
  plateProvince: string;
  areas: AreaDef[];
  roads?: RoadDef[];
}

const p = (latitude: number, longitude: number): LatLng => ({ latitude, longitude });
const line = (points: [number, number][]): LatLng[] => points.map(([lat, lng]) => p(lat, lng));
const area = (key: string, en: string, ar: string, ckb: string, lat: number, lng: number): AreaDef => ({
  key,
  name: { en, ar, ckb },
  location: p(lat, lng),
});

export const CITIES: readonly CityDef[] = [
  {
    key: 'baghdad',
    name: { en: 'Baghdad', ar: 'بغداد', ckb: 'بەغدا' },
    center: p(33.3152, 44.3661),
    plateProvince: 'بغداد',
    areas: [
      area('karrada', 'Karrada', 'الكرادة', 'کەڕادە', 33.2983, 44.4209),
      area('mansour', 'Mansour', 'المنصور', 'مەنسوور', 33.3175, 44.3391),
      area('adhamiya', 'Adhamiya', 'الأعظمية', 'ئەعزەمیە', 33.3693, 44.3594),
      area('kadhimiya', 'Kadhimiya', 'الكاظمية', 'کازمیە', 33.3782, 44.3376),
      area('zayouna', 'Zayouna', 'زيونة', 'زەیوونە', 33.3264, 44.4575),
      area('yarmouk', 'Yarmouk', 'اليرموك', 'یەرمووک', 33.295, 44.35),
      area('saydiya', 'Saydiya', 'السيدية', 'سەیدیە', 33.2512, 44.3566),
      area('dora', 'Dora', 'الدورة', 'دۆرە', 33.2506, 44.404),
      area('waziriya', 'Waziriya', 'الوزيرية', 'وەزیریە', 33.3662, 44.3924),
      area('new-baghdad', 'New Baghdad', 'بغداد الجديدة', 'بەغدای نوێ', 33.3026, 44.4899),
      area('sadr-city', 'Sadr City', 'مدينة الصدر', 'شاری سەدر', 33.3906, 44.4571),
      area('ghazaliya', 'Ghazaliya', 'الغزالية', 'غەزالیە', 33.3486, 44.2764),
      area('amiriya', 'Amiriya', 'العامرية', 'عامریە', 33.2975, 44.2903),
      area('harthiya', 'Harthiya', 'الحارثية', 'حارسیە', 33.303, 44.3711),
      area('shaab', 'Shaab', 'الشعب', 'شەعب', 33.4127, 44.3958),
      area('bab-al-sharqi', 'Bab Al-Sharqi', 'الباب الشرقي', 'باب شەرقی', 33.328, 44.4083),
      area('baladiyat', 'Baladiyat', 'البلديات', 'بەلەدیات', 33.348, 44.481),
      area('hurriya', 'Hurriya', 'الحرية', 'حوڕیە', 33.354, 44.3186),
      area('utaifiya', 'Utaifiya', 'العطيفية', 'عوتەیفیە', 33.3571, 44.3621),
    ],
    roads: [
      {
        key: 'nidal',
        name: { en: 'Al-Nidal St', ar: 'شارع النضال', ckb: 'شەقامی نیزال' },
        line: line([
          [33.32635, 44.42022],
          [33.32592, 44.42111],
          [33.32541, 44.42141],
          [33.30914, 44.42913],
          [33.30769, 44.42986],
          [33.30539, 44.43125],
          [33.30506, 44.43122],
        ]),
      },
      {
        key: 'arasat',
        name: { en: 'Al-Arasat St', ar: 'شارع العرصات', ckb: 'شەقامی عەرەسات' },
        line: line([
          [33.29671, 44.43503],
          [33.29359, 44.42719],
        ]),
      },
      {
        key: 'palestine',
        name: { en: 'Palestine St', ar: 'شارع فلسطين', ckb: 'شەقامی فەلەستین' },
        line: line([
          [33.36818, 44.40518],
          [33.35791, 44.41828],
          [33.35453, 44.42271],
          [33.33487, 44.44779],
        ]),
      },
      {
        key: 'khalid-bin-al-walid',
        name: { en: 'Khalid bin Al-Walid St', ar: 'شارع خالد بن الوليد', ckb: 'شەقامی خالید کوڕی وەلید' },
        line: line([
          [33.30304, 44.44384],
          [33.30276, 44.44355],
          [33.29481, 44.42338],
        ]),
      },
      {
        key: '14-ramadan',
        name: { en: '14th of Ramadan St', ar: 'شارع ١٤ رمضان', ckb: 'شەقامی ١٤ی ڕەمەزان' },
        line: line([
          [33.31828, 44.33823],
          [33.3183, 44.33805],
          [33.3149, 44.3379],
          [33.30499, 44.34102],
          [33.30454, 44.34155],
          [33.30429, 44.34211],
        ]),
      },
      {
        key: 'sheikh-dhari',
        name: { en: 'Sheikh Dhari St', ar: 'شارع الشيخ ضاري', ckb: 'شەقامی شێخ زاری' },
        line: line([
          [33.30429, 44.34211],
          [33.30278, 44.35368],
        ]),
      },
      {
        key: 'mohammed-al-qasim',
        name: { en: 'Mohammed Al-Qasim Expressway', ar: 'طريق محمد القاسم السريع', ckb: 'ڕێگای خێرای محەمەد قاسم' },
        line: line([
          [33.35518, 44.39827],
          [33.35179, 44.40253],
          [33.35062, 44.40375],
          [33.3449, 44.40911],
          [33.34243, 44.41209],
          [33.34156, 44.41287],
          [33.33884, 44.41471],
          [33.33733, 44.41606],
        ]),
      },
      {
        key: 'imam-abu-hanifa',
        name: { en: 'Imam Abu Hanifa St', ar: 'شارع الإمام الأعظم', ckb: 'شەقامی ئیمامی ئەعزەم' },
        line: line([
          [33.37013, 44.36316],
          [33.37165, 44.36038],
          [33.37225, 44.35979],
          [33.37296, 44.35843],
        ]),
      },
      {
        key: 'aimmah-bridge',
        name: { en: 'Al-Aimmah Bridge', ar: 'جسر الأئمة', ckb: 'پردی ئیمامەکان' },
        line: line([
          [33.37296, 44.35843],
          [33.37696, 44.35229],
          [33.37742, 44.35176],
        ]),
      },
    ],
  },
  {
    key: 'erbil',
    name: { en: 'Erbil', ar: 'أربيل', ckb: 'هەولێر' },
    center: p(36.1912, 44.0092),
    plateProvince: 'أربيل',
    areas: [
      area('ankawa', 'Ankawa', 'عنكاوا', 'عەنکاوە', 36.2284, 43.9953),
      area('dream-city', 'Dream City', 'دريم ستي', 'دریم سیتی', 36.2058, 43.9765),
      area('italian-village', 'Italian Village', 'القرية الإيطالية', 'گوندی ئیتاڵی', 36.1879, 43.9679),
      area('havalan', 'Havalan', 'هفالان', 'هەڤاڵان', 36.1919, 44.0458),
      area('brayati', 'Brayati', 'برايتي', 'برایەتی', 36.1978, 44.0345),
      area('gulan', 'Gulan', 'كولان', 'گوڵان', 36.1994, 44.0463),
      area('azadi', 'Azadi', 'آزادي', 'ئازادی', 36.1717, 44.0052),
      area('bakhtiari', 'Bakhtiari', 'بختياري', 'بەختیاری', 36.2071, 43.9992),
      area('iskan', 'Iskan', 'الإسكان', 'ئیسکان', 36.179, 44.0167),
      area('citadel', 'Citadel', 'قلعة أربيل', 'قەڵای هەولێر', 36.1912, 44.0092),
    ],
  },
  {
    key: 'basra',
    name: { en: 'Basra', ar: 'البصرة', ckb: 'بەسرە' },
    center: p(30.5085, 47.7804),
    plateProvince: 'البصرة',
    areas: [
      area('ashar', 'Ashar', 'العشار', 'عەشار', 30.5226, 47.8407),
      area('al-jazair', 'Al-Jazair', 'الجزائر', 'جەزائیر', 30.5028, 47.8307),
      area('tuwaisa', 'Tuwaisa', 'الطويسة', 'تووەیسە', 30.5188, 47.8218),
      area('jubaila', 'Jubaila', 'الجبيلة', 'جوبەیلە', 30.5168, 47.7998),
      area('al-qibla', 'Al-Qibla', 'القبلة', 'قیبلە', 30.453, 47.806),
      area('zubair', 'Zubair', 'الزبير', 'زوبەیر', 30.3918, 47.7027),
      area('abu-al-khaseeb', 'Abu Al-Khaseeb', 'أبو الخصيب', 'ئەبولخەسیب', 30.4475, 47.9758),
    ],
  },
  {
    key: 'sulaymaniyah',
    name: { en: 'Sulaymaniyah', ar: 'السليمانية', ckb: 'سلێمانی' },
    center: p(35.565, 45.4329),
    plateProvince: 'السليمانية',
    areas: [
      area('bakrajo', 'Bakrajo', 'بكرجو', 'بەکرەجۆ', 35.5572, 45.3494),
      area('sarchinar', 'Sarchinar', 'سرچنار', 'سەرچنار', 35.5764, 45.3922),
      area('raparin', 'Raparin', 'رابرين', 'ڕاپەڕین', 35.5663, 45.4441),
      area('shorsh', 'Shorsh', 'شورش', 'شۆڕش', 35.5597, 45.4308),
      area('goizha', 'Goizha', 'كويزة', 'گۆیژە', 35.5709, 45.465),
      area('azadi', 'Azadi', 'آزادي', 'ئازادی', 35.5627, 45.4328),
    ],
  },
  {
    key: 'mosul',
    name: { en: 'Mosul', ar: 'الموصل', ckb: 'مووسڵ' },
    center: p(36.34, 43.13),
    plateProvince: 'نينوى',
    areas: [
      area('al-hadba', 'Al-Hadba', 'الحدباء', 'حەدبا', 36.3926, 43.1478),
      area('al-muthanna', 'Al-Muthanna', 'المثنى', 'موسەننا', 36.3735, 43.1732),
      area('nabi-yunus', 'Nabi Yunus', 'النبي يونس', 'نەبی یونس', 36.348, 43.1592),
      area('al-tahrir', 'Al-Tahrir', 'التحرير', 'تەحریر', 36.3901, 43.2017),
      area('al-faisaliya', 'Al-Faisaliya', 'الفيصلية', 'فەیسەڵیە', 36.3472, 43.1435),
      area('mosul-university', 'Mosul University', 'جامعة الموصل', 'زانکۆی مووسڵ', 36.3836, 43.1434),
      area('al-zuhur', 'Al-Zuhur', 'الزهور', 'زوهوور', 36.3776, 43.1811),
      area('old-city', 'Old City', 'المدينة القديمة', 'شاری کۆن', 36.342, 43.13),
    ],
  },
  {
    key: 'najaf',
    name: { en: 'Najaf', ar: 'النجف', ckb: 'نەجەف' },
    center: p(31.996, 44.3146),
    plateProvince: 'النجف',
    areas: [
      area('old-city', 'Old City', 'المدينة القديمة', 'شاری کۆن', 31.996, 44.3146),
      area('kufa', 'Kufa', 'الكوفة', 'کووفە', 32.0344, 44.4031),
      area('al-hanana', 'Al-Hanana', 'الحنانة', 'حەنانە', 32.0037, 44.3338),
      area('hay-al-hussain', 'Hay Al-Hussain', 'حي الحسين', 'گەڕەکی حوسێن', 32.0098, 44.333),
      area('al-ameer', 'Al-Ameer', 'حي الأمير', 'ئەمیر', 32.008, 44.3644),
      area('al-ghadeer', 'Al-Ghadeer', 'الغدير', 'غەدیر', 32.0131, 44.3465),
    ],
  },
  {
    key: 'karbala',
    name: { en: 'Karbala', ar: 'كربلاء', ckb: 'کەربەلا' },
    center: p(32.6164, 44.0324),
    plateProvince: 'كربلاء',
    areas: [
      area('bayn-al-haramayn', 'Bayn al-Haramayn', 'بين الحرمين', 'بەینولحەرەمەین', 32.616, 44.0338),
      area('al-mulhaq', 'Al-Mulhaq', 'الملحق', 'مولحەق', 32.5885, 44.0338),
      area('al-askari', 'Al-Hay Al-Askari', 'الحي العسكري', 'گەڕەکی عەسکەری', 32.65, 43.9764),
      area('al-hurr', 'Al-Hurr', 'الحر', 'حوڕ', 32.625, 44.0),
    ],
  },
  {
    key: 'kirkuk',
    name: { en: 'Kirkuk', ar: 'كركوك', ckb: 'کەرکووک' },
    center: p(35.4681, 44.3922),
    plateProvince: 'كركوك',
    areas: [
      area('rahimawa', 'Rahimawa', 'رحيم آوه', 'ڕەحیماوا', 35.4979, 44.3971),
      area('iskan', 'Iskan', 'الإسكان', 'ئیسکان', 35.4765, 44.4088),
      area('azadi', 'Azadi', 'آزادي', 'ئازادی', 35.4828, 44.4078),
      area('arafa', 'Arafa', 'عرفة', 'عەرەفە', 35.4888, 44.3715),
      area('qoria', 'Qoria', 'القورية', 'قۆریە', 35.4709, 44.3785),
      area('al-musalla', 'Al-Musalla', 'المصلى', 'موسەللا', 35.4635, 44.399),
      area('domiz', 'Domiz', 'دوميز', 'دۆمیز', 35.3915, 44.3807),
      area('wasiti', 'Wasiti', 'الواسطي', 'واستی', 35.419, 44.3521),
    ],
  },
  {
    key: 'duhok',
    name: { en: 'Duhok', ar: 'دهوك', ckb: 'دهۆک' },
    center: p(36.867, 42.988),
    plateProvince: 'دهوك',
    areas: [
      area('masike', 'Masike', 'ماسيكي', 'ماسیکێ', 36.8769, 42.9566),
      area('malta', 'Malta', 'مالطا', 'ماڵتا', 36.8571, 42.9645),
      area('shindokha', 'Shindokha', 'شندوخا', 'شیندۆخا', 36.8491, 42.9635),
      area('nizarke', 'Nizarke', 'نزاركي', 'نزارکێ', 36.837, 43.0516),
      area('baroshke', 'Baroshke', 'باروشكي', 'بارۆشکێ', 36.8605, 43.0018),
      area('sarhildan', 'Sarhildan', 'سرهلدان', 'سەرهەڵدان', 36.8542, 43.0486),
      area('gre-basi', 'Gre Basi', 'كري باسي', 'گرێ باسێ', 36.8658, 42.9914),
    ],
  },
];

/** Generic district labels (keys under `system:demo.area.*`) and where to put them around a centre. */
export const GENERIC_AREAS: readonly { key: GenericAreaKey; bearing: number; distanceM: number }[] = [
  { key: 'center', bearing: 0, distanceM: 0 },
  { key: 'oldTown', bearing: 210, distanceM: 900 },
  { key: 'market', bearing: 120, distanceM: 1300 },
  { key: 'north', bearing: 0, distanceM: 2600 },
  { key: 'south', bearing: 180, distanceM: 2600 },
  { key: 'east', bearing: 90, distanceM: 2800 },
  { key: 'west', bearing: 270, distanceM: 2800 },
  { key: 'university', bearing: 45, distanceM: 3400 },
  { key: 'newTown', bearing: 315, distanceM: 4200 },
  { key: 'industrial', bearing: 150, distanceM: 5200 },
];

export type GenericAreaKey =
  | 'center'
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'university'
  | 'market'
  | 'oldTown'
  | 'newTown'
  | 'industrial';

/** Generic road names (keys under `system:demo.road.*`) for synthetic roads outside the known cities. */
export const GENERIC_ROADS: readonly { key: 'main' | 'ring' | 'market' | 'university'; bearing: number }[] = [
  { key: 'main', bearing: 20 },
  { key: 'ring', bearing: 105 },
  { key: 'market', bearing: 160 },
  { key: 'university', bearing: 65 },
];
