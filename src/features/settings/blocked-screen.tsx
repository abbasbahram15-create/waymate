import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Avatar, Button, EmptyState, ErrorState, ListItem, SkeletonList, Text, useConfirm, useToast } from '@/components/ui';
import { useIsOnline } from '@/features/chat/use-online';
import { useAppLanguage } from '@/i18n/use-app-language';
import { isServiceError } from '@/services/contracts';
import { useBlockedUsers, useUnblockUser } from '@/services/queries';
import type { PublicProfile } from '@/services/types';
import { spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { Group, SettingsPage } from './settings-parts';

export function BlockedScreen() {
  const { t } = useTranslation('settings');
  const { t: te } = useTranslation('errors');
  const { language } = useAppLanguage();
  const online = useIsOnline();
  const blocked = useBlockedUsers();
  const unblock = useUnblockUser();
  const confirm = useConfirm();
  const toast = useToast();

  const nameOf = (p: PublicProfile) => p.altNames?.[language] ?? p.displayName;

  const onUnblock = async (person: PublicProfile) => {
    const name = nameOf(person);
    const ok = await confirm({ title: t('blocked.confirmTitle', { name }), message: t('blocked.confirmMessage'), confirmLabel: t('blocked.unblock') });
    if (!ok) return;
    try {
      await unblock.mutateAsync(person.id);
      haptic('success');
      toast.show({ message: t('blocked.unblocked', { name }), tone: 'success' });
    } catch (e) {
      haptic('error');
      toast.show({ message: te(isServiceError(e) ? e.code : 'unknown'), tone: 'danger' });
    }
  };

  const people = blocked.data ?? [];
  return (
    <SettingsPage title={t('blocked.title')} testID="settings-blocked-screen">
      {!online ? (
        <Text variant="caption" color="textSecondary">
          {t('blocked.offline')}
        </Text>
      ) : null}
      {blocked.isPending && !blocked.data ? (
        <SkeletonList rows={3} avatar />
      ) : blocked.isError && !blocked.data ? (
        <ErrorState error={blocked.error} onRetry={() => void blocked.refetch()} />
      ) : people.length === 0 ? (
        <View style={styles.empty}>
          <EmptyState illustration="safety" title={t('blocked.empty.title')} message={t('blocked.empty.message')} />
        </View>
      ) : (
        <Group>
          {people.map((p) => (
            <ListItem
              key={p.id}
              title={nameOf(p)}
              leading={<Avatar name={nameOf(p)} color={p.avatarColor} uri={p.avatarUrl} size={40} />}
              trailing={<Button title={t('blocked.unblock')} variant="tertiary" size="sm" onPress={() => void onUnblock(p)} testID={`unblock-${p.id}`} />}
            />
          ))}
        </Group>
      )}
    </SettingsPage>
  );
}

const styles = StyleSheet.create({ empty: { paddingTop: spacing.xl } });
