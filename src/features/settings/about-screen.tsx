import Constants from 'expo-constants';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet, View } from 'react-native';

import { Banner, Button, IconTile, ListItem, Sheet, Text, useConfirm, useToast } from '@/components/ui';
import { APP_NAME, IS_DEMO } from '@/config/app';
import { useFormat } from '@/i18n/format';
import { services } from '@/services';
import { queryClient } from '@/services/query-client';
import { useSessionStore } from '@/stores/session-store';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';
import { logger } from '@/utils/logger';

import { useOnboardingStore } from '../onboarding/onboarding-store';
import { clearTrustedContacts } from '../safety/trusted-contacts';
import { LegalSheet, type LegalKind } from './legal-sheet';
import { Group, SettingsPage } from './settings-parts';

const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

/** Project names and licences are not translated. */
const LICENCES: readonly { name: string; licence: string }[] = [
  { name: 'OpenStreetMap data', licence: 'ODbL 1.0' },
  { name: 'OpenFreeMap tiles', licence: 'OpenStreetMap ODbL, OpenMapTiles BSD-3' },
  { name: 'MapLibre GL JS', licence: 'BSD-3-Clause' },
  { name: 'OSRM routing', licence: 'BSD-2-Clause' },
  { name: 'Photon geocoder', licence: 'Apache-2.0' },
  { name: 'Expo, React Native, React', licence: 'MIT' },
  { name: 'TanStack Query, Zustand, Zod', licence: 'MIT' },
  { name: 'i18next, date-fns, Turf.js', licence: 'MIT' },
  { name: 'Plus Jakarta Sans', licence: 'SIL OFL 1.1' },
  { name: 'Vazirmatn', licence: 'SIL OFL 1.1' },
  { name: 'Ionicons, Material Design Icons', licence: 'MIT, Apache-2.0' },
];

export function AboutScreen() {
  const { t } = useTranslation('settings');
  const f = useFormat();
  const confirm = useConfirm();
  const toast = useToast();
  const [legal, setLegal] = useState<LegalKind | null>(null);
  const [licences, setLicences] = useState(false);
  const version = Constants.expoConfig?.version ?? '0.1.0';

  const resetDemo = async () => {
    const demo = services.demo;
    if (!demo) return;
    const ok = await confirm({ title: t('about.demo.confirmTitle'), message: t('about.demo.confirmMessage'), confirmLabel: t('about.demo.confirm'), destructive: true });
    if (!ok) return;
    try {
      await demo.reset();
      await clearTrustedContacts();
      useSessionStore.getState().setSignedOut();
      useOnboardingStore.getState().reset();
      queryClient.clear();
      haptic('success');
      toast.show({ message: t('about.demo.done'), tone: 'success' });
    } catch (e) {
      logger.warn('Demo reset failed', e);
    }
  };

  return (
    <SettingsPage title={t('about.title')} testID="settings-about-screen">
      <View style={styles.hero}>
        <Text variant="display" align="center">
          {APP_NAME}
        </Text>
        <Text variant="callout" color="textSecondary" align="center" tabular>
          {t('about.version', { version: f.digits(version) })}
        </Text>
        <Text variant="body" color="textSecondary" align="center" style={styles.tagline}>
          {t('about.tagline')}
        </Text>
      </View>

      <Group>
        <ListItem
          title={t('about.osm')}
          subtitle={t('about.osmHint')}
          leading={<IconTile icon={{ name: 'map' }} tone="success" />}
          onPress={() => void Linking.openURL(OSM_COPYRIGHT_URL).catch((e: unknown) => logger.warn('Could not open link', e))}
          testID="about-osm"
        />
        <ListItem title={t('about.licences')} leading={<IconTile icon={{ name: 'code-slash' }} />} chevron onPress={() => setLicences(true)} testID="about-licences" />
        <ListItem title={t('about.terms')} leading={<IconTile icon={{ name: 'document-text' }} />} chevron onPress={() => setLegal('terms')} testID="about-terms" />
        <ListItem title={t('about.privacy')} leading={<IconTile icon={{ name: 'shield-checkmark' }} />} chevron onPress={() => setLegal('privacy')} testID="about-privacy" />
      </Group>

      {IS_DEMO && services.demo ? (
        <View style={styles.demo}>
          <Banner tone="accent" title={t('about.demo.title')} message={t('about.demo.message')} testID="about-demo" />
          <Button title={t('about.demo.reset')} variant="secondary" icon={{ name: 'refresh' }} onPress={() => void resetDemo()} fullWidth testID="about-reset-demo" />
        </View>
      ) : null}

      <LegalSheet kind={legal} onClose={() => setLegal(null)} />
      <Sheet visible={licences} onClose={() => setLicences(false)} title={t('about.licences')} snap="full">
        <View style={styles.licences}>
          <Text variant="callout" color="textSecondary">
            {t('about.licencesIntro')}
          </Text>
          {LICENCES.map((item) => (
            <View key={item.name} style={styles.licence}>
              <Text variant="bodyStrong">{item.name}</Text>
              <Text variant="caption" color="textSecondary" style={styles.ltr}>
                {item.licence}
              </Text>
            </View>
          ))}
        </View>
      </Sheet>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: spacing.xxs, paddingVertical: spacing.md },
  tagline: { maxWidth: 320, marginTop: spacing.xs },
  demo: { gap: spacing.sm },
  licences: { gap: spacing.sm, paddingBottom: spacing.xl },
  licence: { gap: 2 },
  ltr: { writingDirection: 'ltr' },
});
