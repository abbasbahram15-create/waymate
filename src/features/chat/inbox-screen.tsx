import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { RefreshControl, View } from 'react-native';
import { useState } from 'react';
import type { Edge } from 'react-native-safe-area-context';

import { Banner, Divider, EmptyState, ErrorState, Screen, ScreenHeader, SkeletonList, useActionSheet, useConfirm, useToast } from '@/components/ui';
import { useAppLanguage } from '@/i18n/use-app-language';
import { useBlockUser, useMyId, useThreads, useTrip } from '@/services/queries';
import type { ChatThread } from '@/services/types';
import { spacing } from '@/theme/tokens';

import { useIsOnline } from './use-online';
import { otherPerson, profileName } from './names';
import { isVisibleThread, useThreadPrefsStore } from './thread-prefs-store';
import { ThreadRow } from './thread-row';

const EDGES: Edge[] = ['top'];

function ConnectedRow({ thread, onLongPress }: { thread: ChatThread; onLongPress: (thread: ChatThread) => void }) {
  const myId = useMyId();
  const { language } = useAppLanguage();
  const trip = useTrip(thread.tripId).data;
  const muted = useThreadPrefsStore((s) => Boolean(s.muted[thread.id]));
  return (
    <ThreadRow
      thread={thread}
      myId={myId}
      language={language}
      trip={trip}
      muted={muted}
      onPress={() => router.push({ pathname: '/chat/[threadId]', params: { threadId: thread.id } })}
      onLongPress={() => onLongPress(thread)}
    />
  );
}

export function InboxScreen() {
  const { t } = useTranslation('chat');
  const { language } = useAppLanguage();
  const myId = useMyId();
  const online = useIsOnline();
  const threads = useThreads();
  const deleted = useThreadPrefsStore((s) => s.deleted);
  const sheet = useActionSheet();
  const confirm = useConfirm();
  const toast = useToast();
  const block = useBlockUser();
  const [refreshing, setRefreshing] = useState(false);

  const visible = (threads.data ?? []).filter((th) => isVisibleThread(th, deleted));
  const showingSaved = threads.data !== undefined && (!online || threads.isRefetchError);

  const openActions = (thread: ChatThread) => {
    const other = otherPerson(thread, myId);
    const name = other ? profileName(other, language) : '';
    const { muted, toggleMute, deleteLocally } = {
      muted: Boolean(useThreadPrefsStore.getState().muted[thread.id]),
      toggleMute: useThreadPrefsStore.getState().toggleMute,
      deleteLocally: useThreadPrefsStore.getState().deleteLocally,
    };
    sheet.show({
      title: other ? name : undefined,
      options: [
        {
          label: muted ? t('inbox.actions.unmute') : t('inbox.actions.mute'),
          icon: { name: muted ? 'notifications' : 'notifications-off' },
          onPress: () => {
            toggleMute(thread.id);
            toast.show({ message: muted ? t('inbox.muteOff') : t('inbox.muteOn'), tone: 'neutral' });
          },
        },
        {
          label: t('inbox.actions.delete'),
          icon: { name: 'trash' },
          destructive: true,
          onPress: () => {
            void confirm({
              title: t('inbox.deleteConfirm.title'),
              message: t('inbox.deleteConfirm.message'),
              confirmLabel: t('inbox.deleteConfirm.confirm'),
              destructive: true,
            }).then((ok) => {
              if (!ok) return;
              deleteLocally(thread);
              toast.show({ message: t('inbox.deleted'), tone: 'neutral' });
            });
          },
        },
        ...(other
          ? [
              {
                label: t('inbox.actions.block', { name }),
                icon: { name: 'ban' as const },
                destructive: true,
                onPress: () => {
                  void confirm({
                    title: t('inbox.blockConfirm.title', { name }),
                    message: t('inbox.blockConfirm.message'),
                    confirmLabel: t('inbox.blockConfirm.confirm'),
                    destructive: true,
                  }).then((ok) => {
                    if (!ok) return;
                    block.mutate(other.id, { onSuccess: () => toast.show({ message: t('inbox.blocked', { name }), tone: 'neutral' }) });
                  });
                },
              },
            ]
          : []),
      ],
    });
  };

  let body;
  if (threads.isPending) {
    body = (
      <View style={{ padding: spacing.lg }}>
        <SkeletonList rows={5} avatar />
      </View>
    );
  } else if (threads.isError && threads.data === undefined) {
    body = <ErrorState error={threads.error} onRetry={() => void threads.refetch()} />;
  } else if (visible.length === 0) {
    body = (
      <EmptyState
        illustration="inbox"
        title={t('inbox.emptyTitle')}
        message={t('inbox.emptyMessage')}
        action={{ label: t('inbox.emptyAction'), onPress: () => router.push('/rides') }}
      />
    );
  } else {
    body = (
      <View>
        {visible.map((thread, i) => (
          <View key={thread.id}>
            {i > 0 ? <Divider inset={86} /> : null}
            <ConnectedRow thread={thread} onLongPress={openActions} />
          </View>
        ))}
      </View>
    );
  }

  return (
    <Screen
      edges={EDGES}
      padded={false}
      scroll
      header={<ScreenHeader large title={t('inbox.title')} subtitle={t('inbox.subtitle')} />}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void threads.refetch().finally(() => setRefreshing(false));
          }}
        />
      }
    >
      {showingSaved ? (
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          <Banner tone="warning" icon={{ name: 'cloud-offline' }} message={t('inbox.offline')} />
        </View>
      ) : null}
      {body}
    </Screen>
  );
}
