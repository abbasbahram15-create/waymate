/**
 * Well-known places in nine Iraqi cities, with names in English, Arabic and Kurdish (Sorani).
 *
 * Used when search is offline (Photon unreachable), to label map points without the network, and to
 * boost search results for queries Photon handles poorly (Arabic / Kurdish spellings).
 *
 * Coordinates were checked against OpenStreetMap on 2026-12-05 (Photon search + Nominatim lookup of the
 * OSM object noted next to each entry; the point is the object's centroid). Data © OpenStreetMap
 * contributors, ODbL. Kurdish names use Kurdish letters (ک ی ە ێ ۆ ڕ ڵ), never ك or ي.
 */
import { distanceM } from '@/utils/geo';

import type { LanguageCode, LatLng, Place } from '../types';

export type CuratedCityKey =
  | 'baghdad'
  | 'erbil'
  | 'basra'
  | 'mosul'
  | 'sulaymaniyah'
  | 'duhok'
  | 'kirkuk'
  | 'najaf'
  | 'karbala';

export type CuratedCategory =
  | 'city'
  | 'town'
  | 'neighbourhood'
  | 'square'
  | 'airport'
  | 'university'
  | 'shrine'
  | 'mosque'
  | 'landmark'
  | 'market'
  | 'mall'
  | 'park'
  | 'museum'
  | 'stadium'
  | 'hospital'
  | 'station';

export type TrilingualName = Record<LanguageCode, string>;

export interface CuratedPlace {
  key: string;
  city: CuratedCityKey;
  category: CuratedCategory;
  name: TrilingualName;
  /** Other spellings people search for (any script). */
  aliases?: readonly string[];
  location: LatLng;
}

export const CURATED_CITIES: Record<CuratedCityKey, TrilingualName> = {
  baghdad: { en: 'Baghdad', ar: 'بغداد', ckb: 'بەغدا' },
  erbil: { en: 'Erbil', ar: 'أربيل', ckb: 'هەولێر' },
  basra: { en: 'Basra', ar: 'البصرة', ckb: 'بەسرە' },
  mosul: { en: 'Mosul', ar: 'الموصل', ckb: 'مووسڵ' },
  sulaymaniyah: { en: 'Sulaymaniyah', ar: 'السليمانية', ckb: 'سلێمانی' },
  duhok: { en: 'Duhok', ar: 'دهوك', ckb: 'دهۆک' },
  kirkuk: { en: 'Kirkuk', ar: 'كركوك', ckb: 'کەرکووک' },
  najaf: { en: 'Najaf', ar: 'النجف', ckb: 'نەجەف' },
  karbala: { en: 'Karbala', ar: 'كربلاء', ckb: 'کەربەلا' },
};

const p = (
  key: string,
  city: CuratedCityKey,
  category: CuratedCategory,
  latitude: number,
  longitude: number,
  en: string,
  ar: string,
  ckb: string,
  aliases?: readonly string[],
): CuratedPlace => ({ key, city, category, name: { en, ar, ckb }, location: { latitude, longitude }, aliases });

export const CURATED_PLACES: readonly CuratedPlace[] = [
  // --- Baghdad -------------------------------------------------------------------------------
  p('baghdad', 'baghdad', 'city', 33.30617, 44.38722, 'Baghdad', 'بغداد', 'بەغدا'), // R5638803
  p('tahrir-square', 'baghdad', 'square', 33.32829, 44.40841, 'Tahrir Square', 'ساحة التحرير', 'مەیدانی تەحریر', ['Freedom Monument', 'نصب الحرية']), // W1237714669
  p('baghdad-airport', 'baghdad', 'airport', 33.26768, 44.22892, 'Baghdad International Airport', 'مطار بغداد الدولي', 'فڕۆکەخانەی نێودەوڵەتیی بەغدا'), // W28647537 (terminal)
  p('university-of-baghdad', 'baghdad', 'university', 33.2727, 44.37955, 'University of Baghdad', 'جامعة بغداد', 'زانکۆی بەغدا'), // W4493601
  p('mustansiriyah-university', 'baghdad', 'university', 33.36673, 44.40216, 'Al-Mustansiriya University', 'الجامعة المستنصرية', 'زانکۆی موستەنسیرییە'), // W83069915
  p('university-of-technology', 'baghdad', 'university', 33.31206, 44.44723, 'University of Technology', 'الجامعة التكنولوجية', 'زانکۆی تەکنەلۆجی'), // W83672623
  p('kadhimiya-shrine', 'baghdad', 'shrine', 33.38036, 44.33817, 'Al-Kadhimiya Shrine', 'العتبة الكاظمية', 'مەرقەدی کازمییە', ['Kadhimain']), // W1245988816
  p('abu-hanifa-mosque', 'baghdad', 'mosque', 33.37206, 44.35858, 'Abu Hanifa Mosque', 'جامع أبو حنيفة النعمان', 'مزگەوتی ئەبو حەنیفە'), // W1208663973
  p('mustansiriya-madrasah', 'baghdad', 'landmark', 33.33853, 44.38957, 'Mustansiriya Madrasah', 'المدرسة المستنصرية', 'قوتابخانەی موستەنسیرییە'), // R1244584
  p('mutanabbi-street', 'baghdad', 'market', 33.34184, 44.3899, 'Al-Mutanabbi Street', 'شارع المتنبي', 'شەقامی موتەنەببی'), // W1174891957
  p('shorja', 'baghdad', 'market', 33.33971, 44.39597, 'Shorja Market', 'سوق الشورجة', 'بازاڕی شۆرجە'), // N2486263829
  p('baghdad-tower', 'baghdad', 'landmark', 33.30326, 44.35426, 'Baghdad Tower', 'برج بغداد', 'تاوەری بەغدا'), // W1091808365
  p('zawraa-park', 'baghdad', 'park', 33.3142, 44.3779, 'Zawraa Park', 'متنزه الزوراء', 'پارکی زەورا'), // W83673023
  p('iraq-museum', 'baghdad', 'museum', 33.32865, 44.38595, 'Iraq Museum', 'المتحف العراقي', 'مۆزەخانەی ئێراق'), // R1242962
  p('shaab-stadium', 'baghdad', 'stadium', 33.32494, 44.43544, 'Al-Shaab International Stadium', 'ملعب الشعب الدولي', 'یاریگای نێودەوڵەتیی شەعب'), // W1494484768
  p('baghdad-mall', 'baghdad', 'mall', 33.31192, 44.36442, 'Baghdad Mall', 'بغداد مول', 'بەغدا مۆڵ'), // W832799038
  p('mansour-mall', 'baghdad', 'mall', 33.32028, 44.35284, 'Mansour Mall', 'مول المنصور', 'مەنسوور مۆڵ'), // W1167428601
  p('firdos-square', 'baghdad', 'square', 33.31432, 44.42121, 'Firdos Square', 'ساحة الفردوس', 'مەیدانی فیردەوس'), // W1237713228
  p('tayaran-square', 'baghdad', 'square', 33.33092, 44.41268, 'Tayaran Square', 'ساحة الطيران', 'مەیدانی تەیەران'), // W837367985
  p('kahramana-square', 'baghdad', 'square', 33.31133, 44.42411, 'Kahramana Square', 'ساحة كهرمانة', 'مەیدانی کەهرەمانە'), // W1289607172
  p('nisour-square', 'baghdad', 'square', 33.30257, 44.35643, 'Nisour Square', 'ساحة النسور', 'مەیدانی نیسوور'), // W1327910690
  p('medical-city', 'baghdad', 'hospital', 33.34791, 44.37827, 'Medical City', 'مدينة الطب', 'شاری پزیشکی'), // W82659217
  p('martyrs-monument', 'baghdad', 'landmark', 33.34345, 44.44612, 'Al-Shaheed Monument', 'نصب الشهيد', 'مۆنۆمێنتی شەهید', ['Martyrs Monument']), // W1089391780
  p('unknown-soldier', 'baghdad', 'landmark', 33.30855, 44.38916, 'Unknown Soldier Monument', 'نصب الجندي المجهول', 'مۆنۆمێنتی سەربازی نەناسراو'), // W1076927375
  p('baghdad-central-station', 'baghdad', 'station', 33.32504, 44.37927, 'Baghdad Central Station', 'محطة بغداد العالمية', 'وێستگەی ناوەندیی شەمەندەفەری بەغدا'), // N14196696994
  p('karrada', 'baghdad', 'neighbourhood', 33.29835, 44.42087, 'Karrada', 'الكرادة', 'کەڕادە'), // R2964648
  p('mansour', 'baghdad', 'neighbourhood', 33.31748, 44.33906, 'Mansour', 'المنصور', 'مەنسوور'), // N12044401997
  p('adhamiya', 'baghdad', 'neighbourhood', 33.36935, 44.35944, 'Adhamiya', 'الأعظمية', 'ئەعزەمییە'), // R2964395
  p('kadhimiya', 'baghdad', 'neighbourhood', 33.37823, 44.33755, 'Kadhimiya', 'الكاظمية', 'کازمییە'), // N2486307286
  p('zayouna', 'baghdad', 'neighbourhood', 33.3264, 44.45751, 'Zayouna', 'زيونة', 'زەیوونە'), // N12044401988
  p('jadriya', 'baghdad', 'neighbourhood', 33.28353, 44.39381, 'Jadriya', 'الجادرية', 'جادرییە'), // N12044401990
  p('sadr-city', 'baghdad', 'neighbourhood', 33.39059, 44.45707, 'Sadr City', 'مدينة الصدر', 'شاری سەدر'), // N2486307716

  // --- Erbil ---------------------------------------------------------------------------------
  p('erbil', 'erbil', 'city', 36.19117, 44.00941, 'Erbil', 'أربيل', 'هەولێر', ['Hawler', 'Arbil']), // N599019138
  p('erbil-citadel', 'erbil', 'landmark', 36.19143, 44.00927, 'Erbil Citadel', 'قلعة أربيل', 'قەڵای هەولێر'), // W34133277
  p('erbil-airport', 'erbil', 'airport', 36.23354, 43.9553, 'Erbil International Airport', 'مطار أربيل الدولي', 'فڕۆکەخانەی نێودەوڵەتیی هەولێر'), // W195492890 (terminal)
  p('salahaddin-university', 'erbil', 'university', 36.1439, 44.02498, 'Salahaddin University', 'جامعة صلاح الدين', 'زانکۆی سەلاحەدین'), // W686923804
  p('family-mall-erbil', 'erbil', 'mall', 36.21015, 44.04574, 'Family Mall', 'فاميلي مول', 'فامیلی مۆڵ'), // W548909902
  p('majidi-mall', 'erbil', 'mall', 36.19539, 44.06515, 'Majidi Mall', 'ماجدي مول', 'ماجیدی مۆڵ'), // W264589657
  p('sami-abdulrahman-park', 'erbil', 'park', 36.19095, 43.98322, 'Sami Abdulrahman Park', 'متنزه سامي عبد الرحمن', 'پارکی سامی عەبدولڕەحمان'), // N2400418953
  p('shanadar-park', 'erbil', 'park', 36.18202, 44.00185, 'Shanadar Park', 'متنزه شاندر', 'پارکی شانەدەر'), // W198246711
  p('mudhafaria-minaret', 'erbil', 'landmark', 36.18751, 43.99971, 'Mudhafaria Minaret', 'منارة المظفرية', 'منارەی چۆلی', ['Choli Minaret']), // W198222756
  p('qaysari-bazaar-erbil', 'erbil', 'market', 36.18849, 44.00917, 'Qaysari Bazaar', 'سوق القيصرية', 'بازاڕی قەیسەری'), // W121530528
  p('franso-hariri-stadium', 'erbil', 'stadium', 36.17257, 44.01167, 'Franso Hariri Stadium', 'ملعب فرانسو حريري', 'یاریگای فرانسۆ هەریری'), // W258435257
  p('rizgary-hospital', 'erbil', 'hospital', 36.19123, 44.03874, 'Rizgary Hospital', 'مستشفى رزكاري', 'نەخۆشخانەی ڕزگاری'), // W542836295
  p('ankawa', 'erbil', 'neighbourhood', 36.22836, 43.99533, 'Ankawa', 'عنكاوا', 'عەنکاوە', ['Ainkawa']), // W779291148

  // --- Basra ---------------------------------------------------------------------------------
  p('basra', 'basra', 'city', 30.49524, 47.8091, 'Basra', 'البصرة', 'بەسرە', ['Basrah']), // N428339490
  p('basra-airport', 'basra', 'airport', 30.54505, 47.66991, 'Basra International Airport', 'مطار البصرة الدولي', 'فڕۆکەخانەی نێودەوڵەتیی بەسرە'), // W946392480
  p('university-of-basrah', 'basra', 'university', 30.56115, 47.74595, 'University of Basrah', 'جامعة البصرة', 'زانکۆی بەسرە'), // R20812819 (Karmat Ali campus)
  p('basra-international-stadium', 'basra', 'stadium', 30.43993, 47.77986, 'Basra International Stadium', 'ملعب البصرة الدولي', 'یاریگای نێودەوڵەتیی بەسرە', ['Basra Sports City']), // W412501346
  p('ashar', 'basra', 'neighbourhood', 30.5219, 47.83439, 'Ashar', 'العشار', 'عەشار'), // N12969485134
  p('basrah-museum', 'basra', 'museum', 30.49737, 47.86095, 'Basrah Museum', 'متحف البصرة الحضاري', 'مۆزەخانەی بەسرە'), // N4072387732
  p('basra-teaching-hospital', 'basra', 'hospital', 30.50726, 47.851, 'Basra Teaching Hospital', 'مستشفى البصرة التعليمي', 'نەخۆشخانەی فێرکاریی بەسرە'), // N13661975042
  p('umm-qasr', 'basra', 'town', 30.03234, 47.92146, 'Umm Qasr', 'أم قصر', 'ئوم قەسر'), // N297446410
  p('zubair', 'basra', 'town', 30.39177, 47.7027, 'Zubair', 'الزبير', 'زوبەیر'), // N237489444

  // --- Mosul ---------------------------------------------------------------------------------
  p('mosul', 'mosul', 'city', 36.34158, 43.12914, 'Mosul', 'الموصل', 'مووسڵ'), // N94312904
  p('nuri-mosque', 'mosul', 'mosque', 36.34275, 43.12678, 'Great Mosque of al-Nuri', 'جامع النوري الكبير', 'مزگەوتی گەورەی نووری', ['Al-Hadba']), // W468118902
  p('university-of-mosul', 'mosul', 'university', 36.38359, 43.14341, 'University of Mosul', 'جامعة الموصل', 'زانکۆی مووسڵ'), // R12272928
  p('mosul-museum', 'mosul', 'museum', 36.33776, 43.13924, 'Mosul Museum', 'متحف الموصل الحضاري', 'مۆزەخانەی مووسڵ'), // N4774575834
  p('nabi-yunus-mosque', 'mosul', 'mosque', 36.34799, 43.1592, 'Nabi Yunus Mosque', 'جامع النبي يونس', 'مزگەوتی پێغەمبەر یونس'), // N12919557661
  p('mosul-airport', 'mosul', 'airport', 36.30509, 43.14812, 'Mosul Airport', 'مطار الموصل', 'فڕۆکەخانەی مووسڵ'), // W288583827
  p('nergal-gate', 'mosul', 'landmark', 36.37113, 43.14773, 'Nergal Gate', 'بوابة نركال', 'دەروازەی نێرگال'), // N5017127026

  // --- Sulaymaniyah --------------------------------------------------------------------------
  p('sulaymaniyah', 'sulaymaniyah', 'city', 35.55705, 45.4426, 'Sulaymaniyah', 'السليمانية', 'سلێمانی', ['Slemani', 'Sulaimani']), // N663060430
  p('sulaimani-airport', 'sulaymaniyah', 'airport', 35.56141, 45.31701, 'Sulaimani International Airport', 'مطار السليمانية الدولي', 'فڕۆکەخانەی نێودەوڵەتیی سلێمانی', ['Jalal Talabani International Airport', 'فڕۆکەخانەی نێودەوڵەتی جەلال تاڵەبانی']), // W262489368
  p('university-of-sulaimani', 'sulaymaniyah', 'university', 35.5781, 45.36095, 'University of Sulaimani', 'جامعة السليمانية', 'زانکۆی سلێمانی'), // R7145771
  p('azadi-park-sulaimani', 'sulaymaniyah', 'park', 35.56486, 45.43079, 'Azadi Park', 'متنزه آزادي', 'پارکی ئازادی'), // W232643901
  p('amna-suraka', 'sulaymaniyah', 'museum', 35.56224, 45.4254, 'Amna Suraka Museum', 'متحف أمنه سوركه', 'مۆزەخانەی ئەمنە سوورەکە'), // W777724925
  p('slemani-museum', 'sulaymaniyah', 'museum', 35.55733, 45.42568, 'Slemani Museum', 'متحف السليمانية', 'مۆزەخانەی سلێمانی'), // R14585092
  p('sulaimani-grand-mosque', 'sulaymaniyah', 'mosque', 35.55799, 45.44043, 'Grand Mosque of Sulaymaniyah', 'جامع السليمانية الكبير', 'مزگەوتی گەورەی سلێمانی'), // W764598822
  p('family-mall-sulaimani', 'sulaymaniyah', 'mall', 35.54156, 45.42913, 'Family Mall', 'فاميلي مول', 'فامیلی مۆڵ'), // W489218069
  p('chavy-land', 'sulaymaniyah', 'park', 35.58253, 45.46859, 'Chavy Land', 'جافي لاند', 'چاڤی لاند'), // W460708337
  p('hawari-shar', 'sulaymaniyah', 'park', 35.61725, 45.43666, 'Hawari Shar Park', 'متنزه هواري شار', 'پارکی هەواری شار'), // W319845445

  // --- Duhok ---------------------------------------------------------------------------------
  p('duhok', 'duhok', 'city', 36.85426, 42.99245, 'Duhok', 'دهوك', 'دهۆک', ['Dohuk']), // N99474380
  p('university-of-duhok', 'duhok', 'university', 36.86325, 42.92062, 'University of Duhok', 'جامعة دهوك', 'زانکۆی دهۆک'), // W514544364
  p('duhok-dam', 'duhok', 'landmark', 36.8758, 43.00497, 'Duhok Dam', 'سد دهوك', 'بەنداوی دهۆک'), // W121239134
  p('mazi-supermarket', 'duhok', 'mall', 36.85859, 42.98258, 'Mazi Supermarket', 'أسواق مازي', 'سوپەرمارکێتی مازی', ['Mazi Mall']), // N2549370523
  p('azadi-hospital-duhok', 'duhok', 'hospital', 36.84981, 43.00365, 'Azadi Hospital', 'مستشفى آزادي', 'نەخۆشخانەی ئازادی'), // W229482459
  p('duhok-stadium', 'duhok', 'stadium', 36.85191, 42.99637, 'Duhok Stadium', 'ملعب دهوك', 'یاریگای دهۆک'), // W194416353
  p('duhok-bazaar', 'duhok', 'market', 36.86204, 42.99797, 'Duhok Bazaar', 'سوق دهوك', 'بازاڕی دهۆک'), // W248092478
  p('dream-city-duhok', 'duhok', 'park', 36.85685, 42.98191, 'Dream City', 'مدينة الأحلام', 'شاری خەونەکان'), // W248092479

  // --- Kirkuk --------------------------------------------------------------------------------
  p('kirkuk', 'kirkuk', 'city', 35.47193, 44.39539, 'Kirkuk', 'كركوك', 'کەرکووک'), // N248436981
  p('kirkuk-citadel', 'kirkuk', 'landmark', 35.4718, 44.39741, 'Kirkuk Citadel', 'قلعة كركوك', 'قەڵای کەرکووک'), // R16143785
  p('kirkuk-airport', 'kirkuk', 'airport', 35.47032, 44.34551, 'Kirkuk International Airport', 'مطار كركوك الدولي', 'فڕۆکەخانەی نێودەوڵەتیی کەرکووک'), // W279772123
  p('university-of-kirkuk', 'kirkuk', 'university', 35.39184, 44.34123, 'University of Kirkuk', 'جامعة كركوك', 'زانکۆی کەرکووک'), // W813679812
  p('baba-gurgur', 'kirkuk', 'landmark', 35.52677, 44.35024, 'Baba Gurgur Eternal Fire', 'النار الأزلية في بابا كركر', 'ئاگری هەمیشەیی بابە گوڕگوڕ'), // N5067956728
  p('kirkuk-qaysari', 'kirkuk', 'market', 35.46754, 44.39756, 'Kirkuk Qaysari Bazaar', 'قيصرية كركوك', 'قەیسەریی کەرکووک'), // W813662122
  p('azadi-hospital-kirkuk', 'kirkuk', 'hospital', 35.46983, 44.41261, 'Azadi Teaching Hospital', 'مستشفى آزادي التعليمي', 'نەخۆشخانەی فێرکاریی ئازادی'), // R11078306

  // --- Najaf ---------------------------------------------------------------------------------
  p('najaf', 'najaf', 'city', 32.00102, 44.32999, 'Najaf', 'النجف', 'نەجەف'), // N348117530
  p('imam-ali-shrine', 'najaf', 'shrine', 31.99578, 44.31268, 'Imam Ali Shrine', 'العتبة العلوية المقدسة', 'مەرقەدی ئیمام عەلی'), // W1058116541
  p('najaf-airport', 'najaf', 'airport', 31.98926, 44.40373, 'Najaf International Airport', 'مطار النجف الدولي', 'فڕۆکەخانەی نێودەوڵەتیی نەجەف'), // W707043682
  p('wadi-al-salam', 'najaf', 'landmark', 32.02345, 44.29329, 'Wadi al-Salam Cemetery', 'مقبرة وادي السلام', 'گۆڕستانی وادی سەلام'), // W325851897
  p('kufa', 'najaf', 'town', 32.03444, 44.40311, 'Kufa', 'الكوفة', 'کووفە'), // N348089814
  p('kufa-mosque', 'najaf', 'mosque', 32.02917, 44.40024, 'Great Mosque of Kufa', 'مسجد الكوفة المعظم', 'مزگەوتی گەورەی کووفە'), // R15610020
  p('sahla-mosque', 'najaf', 'mosque', 32.03908, 44.37977, 'Al-Sahla Mosque', 'مسجد السهلة', 'مزگەوتی سەهلە'), // W857865681
  p('university-of-kufa', 'najaf', 'university', 32.0316, 44.37252, 'University of Kufa', 'جامعة الكوفة', 'زانکۆی کووفە'), // R14664901

  // --- Karbala -------------------------------------------------------------------------------
  p('karbala', 'karbala', 'city', 32.59841, 44.01579, 'Karbala', 'كربلاء', 'کەربەلا', ['Kerbala']), // N12754635751
  p('imam-hussein-shrine', 'karbala', 'shrine', 32.61629, 44.03322, 'Imam Hussein Shrine', 'العتبة الحسينية المقدسة', 'مەرقەدی ئیمام حوسەین', ['Imam Husayn']), // R14117800
  p('al-abbas-shrine', 'karbala', 'shrine', 32.61698, 44.03634, 'Al-Abbas Shrine', 'العتبة العباسية المقدسة', 'مەرقەدی عەباس'), // W1386064528
  p('university-of-karbala', 'karbala', 'university', 32.59813, 44.09163, 'University of Karbala', 'جامعة كربلاء', 'زانکۆی کەربەلا'), // W1084287506
  p('karbala-stadium', 'karbala', 'stadium', 32.56484, 44.00426, 'Karbala International Stadium', 'ملعب كربلاء الدولي', 'یاریگای نێودەوڵەتیی کەربەلا'), // W469792828
];

// ---------------------------------------------------------------------------------------------
// Search

const ch = (code: number) => String.fromCharCode(code);
/** Letter variants folded together so "كرادة", "الكرادة" and "کەڕادە" find the same place. */
const FOLD: readonly [RegExp, string][] = [
  [new RegExp(`[${ch(0x0623)}${ch(0x0625)}${ch(0x0622)}${ch(0x0671)}]`, 'g'), ch(0x0627)], // alef forms → ا
  [new RegExp(ch(0x0629), 'g'), ch(0x0647)], // ة → ه
  [new RegExp(`[${ch(0x0649)}${ch(0x064a)}${ch(0x06cc)}${ch(0x06ce)}]`, 'g'), ch(0x064a)], // ى ي ی ێ → ي
  [new RegExp(`[${ch(0x0643)}${ch(0x06a9)}]`, 'g'), ch(0x06a9)], // ك ک → ک
  [new RegExp(`[${ch(0x06d5)}${ch(0x06be)}]`, 'g'), ch(0x0647)], // ە ھ → ه
  [new RegExp(ch(0x0695), 'g'), ch(0x0631)], // ڕ → ر
  [new RegExp(ch(0x06b5), 'g'), ch(0x0644)], // ڵ → ل
  [new RegExp(`[${ch(0x06c6)}${ch(0x0624)}]`, 'g'), ch(0x0648)], // ۆ ؤ → و
  [new RegExp(`[${ch(0x064b)}-${ch(0x0652)}${ch(0x0640)}]`, 'g'), ''], // harakat, tatweel
];
/** The Arabic article "ال" glued to a word. */
const ARABIC_ARTICLE = new RegExp(`^${ch(0x0627)}${ch(0x0644)}`);
/** Latin transliterations of the article ("Al-Mansour", "el Kut"). */
const LATIN_ARTICLES: ReadonlySet<string> = new Set(['al', 'el']);

/** Lower-cases, strips accents and punctuation, folds Arabic/Kurdish letter variants and drops "al-". */
export function normalizeForSearch(text: string): string {
  let s = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  for (const [pattern, replacement] of FOLD) s = s.replace(pattern, replacement);
  return s
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) => word.replace(ARABIC_ARTICLE, ''))
    .filter((word) => word !== '' && !LATIN_ARTICLES.has(word))
    .join(' ');
}

const SEARCH_KEYS: ReadonlyMap<string, readonly string[]> = new Map(
  CURATED_PLACES.map((place) => [
    place.key,
    [place.name.en, place.name.ar, place.name.ckb, ...(place.aliases ?? [])].map(normalizeForSearch),
  ]),
);

/** 3 = exact, 2 = a name (or one of its words) starts with the query, 1 = contains it, 0 = no match. */
export function matchScore(keys: readonly string[], query: string): number {
  let best = 0;
  for (const key of keys) {
    if (key === query) return 3;
    if (key.startsWith(query) || key.split(' ').some((word) => word.startsWith(query))) best = 2;
    else if (best < 1 && key.includes(query)) best = 1;
  }
  return best;
}

export function curatedPlaceToPlace(
  entry: CuratedPlace,
  language: LanguageCode,
  kind: Place['kind'] = 'search',
  location: LatLng = entry.location,
): Place {
  const cityName = CURATED_CITIES[entry.city][language];
  const isCity = entry.category === 'city';
  return {
    id: `curated:${entry.key}`,
    name: entry.name[language],
    nameLocalized: { ...entry.name },
    address: isCity ? undefined : cityName,
    location: { latitude: location.latitude, longitude: location.longitude },
    kind,
    category: entry.category,
    city: cityName,
  };
}

export interface CuratedSearchOptions {
  near?: LatLng;
  lang: LanguageCode;
  limit?: number;
  /** Ignore matches scoring below this (see `matchScore`). Default 1. */
  minScore?: number;
}

/** Matching curated places: best match first, then nearest to `near`, then by English name. */
export function searchCuratedPlaces(query: string, opts: CuratedSearchOptions): Place[] {
  const q = normalizeForSearch(query);
  if (!q) return [];
  const minScore = opts.minScore ?? 1;
  const near = opts.near;
  return CURATED_PLACES.map((entry) => ({ entry, score: matchScore(SEARCH_KEYS.get(entry.key) ?? [], q) }))
    .filter(({ score }) => score >= minScore)
    .sort(
      (a, b) =>
        b.score - a.score ||
        (near ? distanceM(near, a.entry.location) - distanceM(near, b.entry.location) : 0) ||
        a.entry.name.en.localeCompare(b.entry.name.en),
    )
    .slice(0, opts.limit ?? 10)
    .map(({ entry }) => curatedPlaceToPlace(entry, opts.lang));
}

/** The curated place closest to `point`, if one is within `maxM` metres. Cities count only as a last resort. */
export function nearestCuratedPlace(point: LatLng, maxM: number): CuratedPlace | null {
  let best: CuratedPlace | null = null;
  let bestD = Infinity;
  for (const entry of CURATED_PLACES) {
    // Prefer named spots over the city's own centre point when both are close.
    const d = distanceM(point, entry.location) + (entry.category === 'city' ? 1500 : 0);
    if (d < bestD) {
      best = entry;
      bestD = d;
    }
  }
  if (!best || distanceM(point, best.location) > maxM) return null;
  return best;
}
