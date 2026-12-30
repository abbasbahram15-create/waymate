import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { IconTile, ListItem, Skeleton, Text, useConfirm, useToast } from '@/components/ui';
import { useFormat, isolateLTR } from '@/i18n/format';
import { isServiceError } from '@/services/contracts';
import { useMe } from '@/services/queries';
import { haptic } from '@/utils/haptics';
import { logger } from '@/utils/logger';

import { deleteAccountAndReset, signOutAndClear } from './account-actions';
import { Group, SettingsPage } from './settings-parts';

/** "+9647701234567" -> "0770 ••• 4567": enough to recognise the number, not enough to copy it. */
export function maskPhone(e164: string): string {
  const national = e164.startsWith('+964') ? `0${e164.slice(4)}` : e164;
  if (national.length < 8) return national;
  // LRM keeps the groups in order next to Arabic-Indic digits.
  return `${national.slice(0, 4)}\u200E ••• \u200E${national.slice(-4)}`;
}

export function AccountScreen() {
  const { t } = useTranslation('settings');
  const { t: te } = useTranslation('errors');
  const f = useFormat();
  const me = useMe();
  const confirm = useConfirm();
  const toast = useToast();

  const signOut = async () => {
    const ok = await confirm({
      title: t('account.signOut.confirmTitle'),
      message: t('account.signOut.confirmMessage'),
      confirmLabel: t('account.signOut.confirm'),
    });
    if (!ok) return;
    try {
      await signOutAndClear();
    } catch (e) {
      logger.warn('Sign out failed', e);
    }
  };

  const deleteAccount = async () => {
    const first = await confirm({
      title: t('account.delete.firstTitle'),
      message: t('account.delete.firstMessage'),
      confirmLabel: t('account.delete.firstAction'),
      destructive: true,
    });
    if (!first) return;
    const second = await confirm({
      title: t('account.delete.secondTitle'),
      message: t('account.delete.secondMessage'),
      confirmLabel: t('account.delete.secondAction'),
      destructive: true,
    });
    if (!second) return;
    try {
      await deleteAccountAndReset();
      haptic('success');
    } catch (e) {
      haptic('error');
      toast.show({ message: isServiceError(e) && e.code === 'network' ? te('network') : t('account.delete.failed'), tone: 'danger' });
    }
  };

  return (
    <SettingsPage title={t('account.title')} testID="settings-account-screen">
      <Group>
        <ListItem
          title={t('account.phone')}
          leading={<IconTile icon={{ name: 'call' }} />}
          trailing={
            me.data ? (
              <Text variant="body" weight="600" tabular>
                {isolateLTR(f.digits(maskPhone(me.data.phone)))}
              </Text>
            ) : (
              <View style={skeletonStyle}>
                <Skeleton height={18} />
              </View>
            )
          }
        />
      </Group>
      <Group>
        <ListItem title={t('account.signOut.title')} leading={<IconTile icon={{ name: 'log-out' }} tone="neutral" />} onPress={() => void signOut()} testID="account-sign-out" />
        <ListItem
          title={t('account.delete.title')}
          subtitle={t('account.delete.hint')}
          leading={<IconTile icon={{ name: 'trash' }} tone="danger" />}
          destructive
          onPress={() => void deleteAccount()}
          testID="account-delete"
        />
      </Group>
    </SettingsPage>
  );
}

const skeletonStyle = { width: 96 } as const;
