import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, RefreshControl, Share, StyleSheet, View } from 'react-native';

import { Avatar, Card, ErrorState, IconTile, ListItem, Rating, Screen, ScreenHeader, Sheet, Skeleton, SwitchRow, Text, useToast, type IconSpec, Button } from '@/components/ui';
import { APP_NAME } from '@/config/app';
import { useIsOnline } from '@/features/chat/use-online';
import { useAppLanguage } from '@/i18n/use-app-language';
import { useFormat } from '@/i18n/format';
import { useMe } from '@/services/queries';
import { useSessionStore } from '@/stores/session-store';
import { layout, spacing } from '@/theme/tokens';
import { baghdadParts } from '@/utils/time';
import { logger } from '@/utils/logger';
import type { Edge } from 'react-native-safe-area-context';

import { Group } from '../settings/settings-parts';
import { SUPPORT_EMAIL } from './contact';
import { ReputationCard } from './reputation-card';

const EDGES: Edge[] = ['top'];

interface MenuRow {
  key: string;
  icon: IconSpec;
  title: string;
  onPress(): void;
}

const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

export function ProfileScreen() {
  const { t } = useTranslation('profile');
  const { t: tc } = useTranslation('common');
  const f = useFormat();
  const { language } = useAppLanguage();
  const toast = useToast();
  const online = useIsOnline();
  const me = useMe();
  const driverMode = useSessionStore((s) => s.driverMode);
  const setDriverMode = useSessionStore((s) => s.setDriverMode);
  const [help, setHelp] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const go = (href: Href) => () => router.push(href);

  const invite = async () => {
    try {
      await Share.share({ message: t('invite.message', { app: APP_NAME }) });
    } catch (e) {
      logger.warn('Share failed', e);
    }
  };

  const menu: MenuRow[] = [
    { key: 'places', icon: { name: 'bookmark' }, title: t('menu.places'), onPress: go('/settings/places') },
    { key: 'settings', icon: { name: 'settings' }, title: t('menu.settings'), onPress: go('/settings') },
    { key: 'safety', icon: { name: 'shield-checkmark' }, title: t('menu.safety'), onPress: go('/safety') },
    { key: 'invite', icon: { name: 'share-social' }, title: t('menu.invite'), onPress: () => void invite() },
    { key: 'help', icon: { name: 'help-circle' }, title: t('menu.help'), onPress: () => setHelp(true) },
    { key: 'about', icon: { name: 'information-circle' }, title: t('menu.about'), onPress: go('/settings/about') },
  ];

  const profile = me.data;
  const memberParts = profile ? baghdadParts(new Date(profile.memberSince)).date : null;
  const memberSinceText = memberParts
    ? t('memberSince', {
        month: tc(`months.${MONTH_KEYS[Number(memberParts.slice(5, 7)) - 1] ?? 'jan'}`),
        year: f.number(Number(memberParts.slice(0, 4)), { useGrouping: false }),
      })
    : '';
  const name = profile ? (profile.altNames?.[language] ?? profile.displayName) : '';

  return (
    <Screen
      scroll
      edges={EDGES}
      header={<ScreenHeader title={tc('tabs.profile')} large />}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void me.refetch().finally(() => setRefreshing(false));
          }}
        />
      }
      contentContainerStyle={styles.content}
      testID="profile-screen"
    >
      <View style={styles.page}>
        {!online && profile ? (
          <Text variant="caption" color="textSecondary">
            {tc('states.offline')}
          </Text>
        ) : null}

        {me.isPending ? (
          <View style={styles.skeleton}>
            <Skeleton height={88} radius={16} />
            <Skeleton height={120} radius={16} />
          </View>
        ) : me.isError && !profile ? (
          <ErrorState error={me.error} onRetry={() => void me.refetch()} />
        ) : profile ? (
          <>
            <Card variant="elevated" padding="lg">
              <View style={styles.me}>
                <Avatar name={name} color={profile.avatarColor} uri={profile.avatarUrl} size={72} verified={profile.driverVerified} />
                <View style={styles.meText}>
                  <Text variant="headline" numberOfLines={2} testID="profile-name">
                    {name}
                  </Text>
                  <Rating value={profile.rating} count={profile.ratingCount} />
                  <Text variant="caption" color="textSecondary">
                    {memberSinceText}
                  </Text>
                </View>
              </View>
            </Card>

            <ReputationCard points={profile.reputation} />

            <Group>
              {profile.hasDriverProfile ? (
                <SwitchRow
                  icon={{ name: 'car-sport' }}
                  title={t('driver.title')}
                  subtitle={driverMode ? t('driver.on') : t('driver.off')}
                  value={driverMode}
                  onValueChange={setDriverMode}
                  testID="profile-driver-mode"
                />
              ) : (
                <ListItem
                  title={t('driver.setup')}
                  subtitle={t('driver.setupHint')}
                  leading={<IconTile icon={{ name: 'car-sport' }} tone="accent" />}
                  chevron
                  onPress={go('/driver/setup')}
                  testID="profile-become-driver"
                />
              )}
            </Group>
          </>
        ) : null}

        <Group>
          {menu.map((row) => (
            <ListItem key={row.key} title={row.title} leading={<IconTile icon={row.icon} />} chevron onPress={row.onPress} testID={`profile-${row.key}`} />
          ))}
        </Group>
      </View>

      <Sheet visible={help} onClose={() => setHelp(false)} title={t('help.title')} snap="full">
        <View style={styles.help}>
          {(['1', '2', '3', '4'] as const).map((n) => (
            <View key={n} style={styles.faq}>
              <Text variant="bodyStrong">{t(`help.q${n}`)}</Text>
              <Text variant="body" color="textSecondary">
                {t(`help.a${n}`)}
              </Text>
            </View>
          ))}
          <Text variant="callout" color="textSecondary">
            {t('help.contact', { email: SUPPORT_EMAIL })}
          </Text>
          <Button
            title={t('help.write')}
            variant="secondary"
            icon={{ name: 'mail' }}
            fullWidth
            onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => toast.show({ message: SUPPORT_EMAIL, tone: 'neutral' }))}
            testID="help-write"
          />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  page: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center', gap: spacing.lg },
  skeleton: { gap: spacing.md },
  me: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  meText: { flex: 1, gap: spacing.xxs },
  help: { gap: spacing.lg, paddingBottom: spacing.xl },
  faq: { gap: spacing.xxs },
});
