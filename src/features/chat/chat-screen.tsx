import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Banner, ErrorState, Screen, SkeletonList, useActionSheet, useConfirm, useToast } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useAppLanguage } from '@/i18n/use-app-language';
import { services } from '@/services';
import {
  useBlockUser,
  useBooking,
  useMarkRead,
  useMessages,
  useMyId,
  useThread,
  useTrip,
  useTypingUsers,
  useUnblockUser,
} from '@/services/queries';
import type { ChatMessage, PublicProfile, SendMessageInput } from '@/services/types';
import { selectEffectiveFix, useLocationStore } from '@/stores/location-store';
import { layout, spacing } from '@/theme/tokens';
import { newId } from '@/utils/id';

import { ChatHeader, TripBanner } from './chat-header';
import { Composer } from './composer';
import { OFFER_CURRENCY, type QuickReplyKey } from './constants';
import { MessageList } from './message-list';
import { otherPerson, profileName, threadTitle } from './names';
import { useOutboxStore } from './outbox-store';
import { PersonSheet } from './person-sheet';
import { PriceOfferSheet } from './price-offer-sheet';
import { QuickReplies } from './quick-replies';
import { tripRoute } from './trip-context';
import { useIsOnline } from './use-online';
import { outboxMessage, useChatSend, type SendFailure } from './use-send';

/** Server messages without their optimistic copies, plus whatever is still unsent, oldest first. */
function mergeMessages(server: readonly ChatMessage[], unsent: readonly ChatMessage[]): ChatMessage[] {
  const confirmed = new Set(server.flatMap((m) => (m.clientId && !m.id.startsWith('local:') ? [m.clientId] : [])));
  const real = server.filter((m) => !m.id.startsWith('local:'));
  const extra = unsent.filter((m) => !m.clientId || !confirmed.has(m.clientId));
  return [...real, ...extra].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function ChatScreen({ threadId }: { threadId: string }) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const { language } = useAppLanguage();
  const myId = useMyId();
  const online = useIsOnline();
  const focused = useIsFocused();
  const sheet = useActionSheet();
  const confirm = useConfirm();
  const toast = useToast();

  const threadQuery = useThread(threadId);
  const messagesQuery = useMessages(threadId);
  const thread = threadQuery.data;
  const trip = useTrip(thread?.tripId).data;
  const booking = useBooking(thread?.bookingId).data?.booking;
  const typingIds = useTypingUsers(threadId);
  const markRead = useMarkRead();
  const block = useBlockUser();
  const unblock = useUnblockUser();

  const [offerOpen, setOfferOpen] = useState(false);
  const [person, setPerson] = useState<PublicProfile | null>(null);

  const onFailure = (failure: SendFailure) => {
    if (failure.code === 'rate_limited') toast.show({ message: t('errors.rateLimited', { seconds: f.number(failure.retryAfterS ?? 5) }), tone: 'warning' });
    else if (failure.code === 'blocked') toast.show({ message: t('errors.blocked'), tone: 'danger' });
  };
  const { send, retry } = useChatSend(threadId, onFailure);

  const entries = useOutboxStore((s) => s.entries);
  const unsent = useMemo(
    () => Object.values(entries).filter((e) => e.threadId === threadId).map(outboxMessage),
    [entries, threadId],
  );
  const serverMessages = messagesQuery.data;
  const messages = useMemo(() => mergeMessages(serverMessages ?? [], unsent), [serverMessages, unsent]);

  // Mark the chat read while it is open and something unread is in it.
  const unread = thread?.unreadCount ?? 0;
  const newestServerId = serverMessages?.at(-1)?.id;
  const { mutate: markThreadRead } = markRead;
  useEffect(() => {
    if (focused && unread > 0) markThreadRead(threadId);
  }, [focused, unread, newestServerId, threadId, markThreadRead]);

  const other = thread ? otherPerson(thread, myId) : undefined;
  const title = thread ? threadTitle(thread, myId, language, t, trip ? tripRoute(trip, t) : undefined) : '';
  const otherName = other ? profileName(other, language) : '';
  const typingPerson = typingIds.length ? thread?.participants.find((p) => p.id === typingIds[0]) : undefined;
  const typingName = typingIds.length === 0 ? null : typingPerson ? profileName(typingPerson, language) : '';
  const isDirect = thread?.kind === 'direct';

  // Leaving the chat ends "is typing" (sent only if it was on).
  useEffect(() => () => services.chat.setTyping(threadId, false), [threadId]);

  const sendText = (text: string) => send({ kind: 'text', text, clientId: newId('msg') });

  const sendOffer = (offer: { amount: number; per: 'seat' | 'trip' }) =>
    send({ kind: 'price_offer', priceOffer: { amount: offer.amount, currency: OFFER_CURRENCY, per: offer.per, bookingId: thread?.bookingId }, clientId: newId('msg') });

  const shareLocation = async () => {
    const rider = booking && booking.riderId === myId ? booking : undefined;
    const ok = await confirm({
      title: t('location.shareTitle'),
      message: isDirect ? t('location.shareMessage', { name: otherName }) : t('location.shareMessageGroup'),
      confirmLabel: t('location.shareConfirm'),
    });
    if (!ok) return;
    const input: SendMessageInput = rider
      ? { kind: 'location', location: { label: rider.pickup.label, location: rider.pickup.location }, clientId: newId('msg') }
      : { kind: 'location', location: { label: t('location.mine'), location: selectEffectiveFix(useLocationStore.getState()).coords }, clientId: newId('msg') };
    send(input);
    toast.show({ message: rider ? t('location.pickupShared') : t('location.sharedToast'), tone: 'success' });
  };

  const openProfile = () => {
    if (!thread) return;
    if (other) {
      if (other.isDriver) router.push({ pathname: '/drivers/[id]', params: { id: other.id } });
      else setPerson(other);
    } else if (thread.tripId) {
      router.push({ pathname: '/trips/[id]', params: { id: thread.tripId } });
    }
  };

  const openMenu = () => {
    if (!thread) return;
    sheet.show({
      title: title,
      options: [
        ...(other
          ? [
              { label: t('menu.profile'), icon: { name: 'person' as const }, onPress: openProfile },
            ]
          : []),
        ...(thread.tripId
          ? [{ label: t('menu.trip'), icon: { name: 'car' as const }, onPress: () => router.push({ pathname: '/trips/[id]', params: { id: thread.tripId as string } }) }]
          : []),
        ...(other
          ? [
              thread.blockedByMe
                ? { label: t('menu.unblock', { name: otherName }), icon: { name: 'checkmark-circle' as const }, onPress: () => unblock.mutate(other.id) }
                : {
                    label: t('menu.block', { name: otherName }),
                    icon: { name: 'ban' as const },
                    destructive: true,
                    onPress: () => {
                      void confirm({ title: t('menu.blockConfirm.title', { name: otherName }), message: t('menu.blockConfirm.message'), confirmLabel: t('menu.blockConfirm.confirm'), destructive: true }).then((ok) => {
                        if (ok) block.mutate(other.id);
                      });
                    },
                  },
              {
                label: t('menu.report', { name: otherName }),
                icon: { name: 'flag' as const },
                destructive: true,
                onPress: () => router.push({ pathname: '/report-user', params: { userId: other.id } }),
              },
            ]
          : []),
      ],
    });
  };

  const header = (
    <View style={styles.headerWrap}>
      <ChatHeader thread={thread} title={title} myId={myId} language={language} typing={typingIds.length > 0} onBack={() => (router.canGoBack() ? router.back() : router.replace('/inbox'))} onProfile={openProfile} onMenu={openMenu} />
      {trip ? <TripBanner trip={trip} /> : null}
      {(!online || messagesQuery.isRefetchError) && serverMessages ? (
        <View style={styles.banner}>
          <Banner tone="warning" icon={{ name: 'cloud-offline' }} message={t('list.offline')} />
        </View>
      ) : null}
    </View>
  );

  let body;
  if (threadQuery.isError && !thread) {
    body = <ErrorState error={threadQuery.error} onRetry={() => void threadQuery.refetch()} />;
  } else if (!thread || messagesQuery.isPending) {
    body = messagesQuery.isError ? (
      <ErrorState error={messagesQuery.error} onRetry={() => void messagesQuery.refetch()} />
    ) : (
      <View style={styles.loading}>
        <SkeletonList rows={5} />
      </View>
    );
  } else if (messagesQuery.isError && !serverMessages) {
    body = <ErrorState error={messagesQuery.error} onRetry={() => void messagesQuery.refetch()} />;
  } else {
    body = (
      <MessageList
        messages={messages}
        thread={thread}
        myId={myId}
        language={language}
        typingName={typingName}
        hasOlder={messagesQuery.hasNextPage}
        loadingOlder={messagesQuery.isFetchingNextPage}
        onLoadOlder={() => void messagesQuery.fetchNextPage()}
        onRetry={retry}
        emptyText={isDirect ? t('list.empty', { name: otherName }) : t('list.emptyGroup')}
      />
    );
  }

  const ready = Boolean(thread) && !messagesQuery.isPending;
  const blocked = thread?.blockedByMe === true && other != null;
  const footer = ready ? (
    <View>
      {!blocked ? (
        <QuickReplies
          onPick={(_key: QuickReplyKey, text) => sendText(text)}
          onOffer={isDirect ? () => setOfferOpen(true) : undefined}
          onShareLocation={() => void shareLocation()}
        />
      ) : null}
      <Composer
        onSend={sendText}
        onTyping={(typing) => services.chat.setTyping(threadId, typing)}
        blockedName={blocked ? otherName : undefined}
        onUnblock={other ? () => unblock.mutate(other.id) : undefined}
        offline={!online}
      />
    </View>
  ) : undefined;

  return (
    <Screen edges={['top', 'bottom']} padded={false} keyboardAvoiding header={header} footer={footer} contentContainerStyle={styles.content}>
      {body}
      <PriceOfferSheet visible={offerOpen} onClose={() => setOfferOpen(false)} onSend={sendOffer} />
      <PersonSheet person={person} language={language} onClose={() => setPerson(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerWrap: { width: '100%', maxWidth: layout.maxContentWidth, alignSelf: 'center' },
  banner: { paddingHorizontal: spacing.md, paddingTop: spacing.xs },
  loading: { padding: spacing.lg },
  content: { paddingBottom: 0 },
});
