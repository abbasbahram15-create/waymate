/**
 * i18next setup. CONTRACT FILE (plumbing, written in Task 0).
 *
 * One JSON file per language and namespace: src/i18n/locales/<lang>/<namespace>.json.
 * Owners per namespace: docs/ARCHITECTURE.md §7. Keys are typed from the English files
 * (src/i18n/i18next.d.ts), so `t('rides:booking.send')` is checked by tsc.
 * Plurals use i18next v4 suffixes; Arabic needs _zero/_one/_two/_few/_many/_other, English and Kurdish _one/_other.
 */
// First: i18next needs Intl.PluralRules, which the phones' JavaScript engine lacks.
import './plural-rules';

import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import enCommon from './locales/en/common.json';
import enErrors from './locales/en/errors.json';
import enOnboarding from './locales/en/onboarding.json';
import enDrive from './locales/en/drive.json';
import enReports from './locales/en/reports.json';
import enRides from './locales/en/rides.json';
import enChat from './locales/en/chat.json';
import enProfile from './locales/en/profile.json';
import enSettings from './locales/en/settings.json';
import enSafety from './locales/en/safety.json';
import enSystem from './locales/en/system.json';
import arCommon from './locales/ar/common.json';
import arErrors from './locales/ar/errors.json';
import arOnboarding from './locales/ar/onboarding.json';
import arDrive from './locales/ar/drive.json';
import arReports from './locales/ar/reports.json';
import arRides from './locales/ar/rides.json';
import arChat from './locales/ar/chat.json';
import arProfile from './locales/ar/profile.json';
import arSettings from './locales/ar/settings.json';
import arSafety from './locales/ar/safety.json';
import arSystem from './locales/ar/system.json';
import ckbCommon from './locales/ckb/common.json';
import ckbErrors from './locales/ckb/errors.json';
import ckbOnboarding from './locales/ckb/onboarding.json';
import ckbDrive from './locales/ckb/drive.json';
import ckbReports from './locales/ckb/reports.json';
import ckbRides from './locales/ckb/rides.json';
import ckbChat from './locales/ckb/chat.json';
import ckbProfile from './locales/ckb/profile.json';
import ckbSettings from './locales/ckb/settings.json';
import ckbSafety from './locales/ckb/safety.json';
import ckbSystem from './locales/ckb/system.json';

export const NAMESPACES = ['common', 'errors', 'onboarding', 'drive', 'reports', 'rides', 'chat', 'profile', 'settings', 'safety', 'system'] as const;
export type Namespace = (typeof NAMESPACES)[number];

export const resources = {
  en: { common: enCommon, errors: enErrors, onboarding: enOnboarding, drive: enDrive, reports: enReports, rides: enRides, chat: enChat, profile: enProfile, settings: enSettings, safety: enSafety, system: enSystem },
  ar: { common: arCommon, errors: arErrors, onboarding: arOnboarding, drive: arDrive, reports: arReports, rides: arRides, chat: arChat, profile: arProfile, settings: arSettings, safety: arSafety, system: arSystem },
  ckb: { common: ckbCommon, errors: ckbErrors, onboarding: ckbOnboarding, drive: ckbDrive, reports: ckbReports, rides: ckbRides, chat: ckbChat, profile: ckbProfile, settings: ckbSettings, safety: ckbSafety, system: ckbSystem },
} as const;

const i18n = createInstance();

void i18n.use(initReactI18next).init({
  resources,
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en', 'ar', 'ckb'],
  ns: NAMESPACES,
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnEmptyString: false,
  initAsync: false,
});

export { i18n };
