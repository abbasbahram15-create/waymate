import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * App configuration (replaces app.json so secrets/keys can come from environment variables).
 *
 * Keys (never commit real values; put them in .env.local or EAS secrets):
 *   GOOGLE_MAPS_ANDROID_KEY  Maps SDK for Android key (restricted to the app's package + SHA-1)
 *   GOOGLE_MAPS_IOS_KEY      Maps SDK for iOS key (restricted to the bundle id). Without it iOS uses Apple Maps.
 *
 * Renaming the app: change APP_NAME here and in src/config/app.ts.
 */
const APP_NAME = 'Axiaway';
const BUNDLE_ID = 'com.axiaway.app';

/** A production build must say what backend it ships with: demo data in a release is never an accident. */
if (process.env.EAS_BUILD_PROFILE === 'production' && !['live', 'demo'].includes(process.env.EXPO_PUBLIC_BACKEND ?? '')) {
  throw new Error('Production builds need EXPO_PUBLIC_BACKEND=live (or =demo for a preview build).');
}

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: 'axiaway',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'axiaway',
  userInterfaceStyle: 'automatic',
  locales: {
    en: './src/i18n/native/en.json',
    ar: './src/i18n/native/ar.json',
    ckb: './src/i18n/native/ckb.json',
  },
  ios: {
    bundleIdentifier: BUNDLE_ID,
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      CFBundleAllowMixedLocalizations: true,
    },
  },
  android: {
    package: BUNDLE_ID,
    adaptiveIcon: {
      backgroundColor: '#1F4FD8',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'VIBRATE'],
    predictiveBackGestureEnabled: false,
  },
  web: {
    output: 'single',
    bundler: 'metro',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#F6F4EF',
        image: './assets/images/splash-icon.png',
        imageWidth: 96,
        dark: { backgroundColor: '#0A0E1A', image: './assets/images/splash-icon.png' },
      },
    ],
    ['expo-localization', { supportsRTL: true, forcesRTL: false }],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Axiaway uses your location to show the map around you, guide you turn by turn and find taxi drivers near you.',
        isIosBackgroundLocationEnabled: false,
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
    [
      'react-native-maps',
      {
        androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_KEY,
        iosGoogleMapsApiKey: process.env.GOOGLE_MAPS_IOS_KEY,
      },
    ],
    'expo-secure-store',
    'expo-status-bar',
    [
      'expo-image-picker',
      {
        photosPermission: 'Axiaway uses your photos so you can add a profile picture and driver documents.',
        cameraPermission: 'Axiaway uses the camera so you can photograph driver documents.',
      },
    ],
    ['expo-notifications', { color: '#1F4FD8' }],
  ],
  experiments: {
    typedRoutes: false,
    reactCompiler: true,
  },
  extra: {
    /** Lets the app choose Google Maps on iOS only when a key was provided at build time. */
    hasGoogleMapsIosKey: Boolean(process.env.GOOGLE_MAPS_IOS_KEY),
  },
});
