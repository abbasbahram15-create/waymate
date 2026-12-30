import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Button, IconButton, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { ChatMessage, ChatThread, ID, LanguageCode } from '@/services/types';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

import { groupMessages, type ChatItem } from './grouping';
import { LocationMessage } from './location-message';
import { MessageBubble, MessageMeta } from './message-bubble';
import { profileName } from './names';
import { PriceOfferCard } from './price-offer-card';
import { SafetyNotice } from './safety-notice';
import { SystemMessage } from './system-message';
import { TypingIndicator } from './typing-indicator';

export interface MessageListProps {
  /** Oldest first, unsent messages included. */
  messages: ChatMessage[];
  thread: ChatThread | undefined;
  myId: ID | null | undefined;
  language: LanguageCode;
  typingName?: string | null;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onRetry: (clientId: string) => void;
  emptyText: string;
}

/** Scrolled further than this from the newest message: show the "go to newest" button. */
const AWAY_PX = 240;

const keyOf = (item: ChatItem) => (item.type === 'day' ? `day-${item.date}` : (item.message.clientId ?? item.message.id));

export function MessageList({ messages, thread, myId, language, typingName, hasOlder, loadingOlder, onLoadOlder, onRetry, emptyText }: MessageListProps) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const theme = useTheme();
  const listRef = useRef<FlatList<ChatItem>>(null);
  const [away, setAway] = useState(false);
  const [missed, setMissed] = useState(0);
  const awayRef = useRef(false);

  // Inverted list: index 0 is the newest message, drawn at the bottom.
  const items = useMemo(() => groupMessages(messages, myId).reverse(), [messages, myId]);
  const people = useMemo(() => new Map((thread?.participants ?? []).map((p) => [p.id, profileName(p, language)])), [thread, language]);
  const isGroup = thread?.kind === 'trip_group';
  const newestId = messages.at(-1)?.clientId ?? messages.at(-1)?.id;
  const newestMine = messages.at(-1)?.senderId === myId;

  useEffect(() => {
    // A message from someone else arrived while scrolled up: say so on the button.
    if (awayRef.current && newestId && !newestMine) setMissed((n) => n + 1);
  }, [newestId, newestMine]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const isAway = e.nativeEvent.contentOffset.y > AWAY_PX;
    awayRef.current = isAway;
    setAway(isAway);
    if (!isAway) setMissed(0);
  };

  const renderItem = ({ item }: { item: ChatItem }) => {
    if (item.type === 'day') {
      return (
        <View style={styles.day}>
          <Text variant="caption" color="textSecondary" weight="600" style={[styles.dayText, { backgroundColor: theme.colors.surfaceAlt }]}>
            {f.dayLabel(item.date)}
          </Text>
        </View>
      );
    }
    const { message, isMine, isFirstInGroup, isLastInGroup } = item;
    const senderName = isMine ? undefined : people.get(message.senderId);
    const local = message.id.startsWith('local:');
    let content;
    switch (message.kind) {
      case 'system':
        content = <SystemMessage message={message} />;
        break;
      case 'price_offer':
        content = (
          <View style={styles.cardRow}>
            <PriceOfferCard message={message} isMine={isMine} senderName={senderName ?? ''} canRespond={thread?.kind === 'direct' && !thread.blockedByMe} />
            {isLastInGroup && message.status !== 'failed' ? <MessageMeta message={message} isMine={isMine} /> : null}
          </View>
        );
        break;
      case 'location':
        content = (
          <View style={styles.cardRow}>
            <LocationMessage message={message} isMine={isMine} />
            {isLastInGroup && message.status !== 'failed' ? <MessageMeta message={message} isMine={isMine} /> : null}
          </View>
        );
        break;
      case 'text':
        content = (
          <MessageBubble
            message={message}
            isMine={isMine}
            isFirstInGroup={isFirstInGroup}
            isLastInGroup={isLastInGroup}
            senderName={isGroup ? senderName : undefined}
            onRetry={onRetry}
          />
        );
        break;
    }
    if (message.status === 'failed' && message.kind !== 'text') {
      content = (
        <View>
          {content}
          <View style={styles.failedRow}>
            <Button title={t('status.failed')} variant="ghost" size="sm" icon={{ name: 'refresh-circle' }} onPress={() => onRetry(message.clientId ?? message.id)} />
          </View>
        </View>
      );
    }
    return local ? <Animated.View entering={FadeInDown.duration(180)}>{content}</Animated.View> : content;
  };

  return (
    <View style={styles.fill}>
      <FlatList
        ref={listRef}
        data={items}
        inverted
        keyExtractor={keyOf}
        renderItem={renderItem}
        onScroll={onScroll}
        scrollEventThrottle={64}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (hasOlder && !loadingOlder) onLoadOlder();
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        // Header = the bottom of an inverted list.
        ListHeaderComponent={typingName !== undefined && typingName !== null ? <TypingIndicator name={typingName || undefined} /> : undefined}
        // Footer = the top: older messages, or the start of the chat.
        ListFooterComponent={
          loadingOlder ? (
            <Text variant="caption" color="textSecondary" align="center" style={styles.earlier}>
              {t('list.loadingEarlier')}
            </Text>
          ) : hasOlder ? (
            <View style={styles.earlier}>
              <Button title={t('list.earlier')} variant="ghost" size="sm" onPress={onLoadOlder} />
            </View>
          ) : (
            <SafetyNotice />
          )
        }
        ListEmptyComponent={
          <Text variant="body" color="textSecondary" align="center" style={styles.earlier}>
            {emptyText}
          </Text>
        }
        contentContainerStyle={styles.content}
        initialNumToRender={20}
        windowSize={9}
        testID="message-list"
      />
      {away ? (
        <View style={styles.toNewest} pointerEvents="box-none">
          {missed > 0 ? (
            <Button
              title={t('list.newMessages')}
              size="sm"
              icon={{ name: 'arrow-down' }}
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              testID="to-newest"
            />
          ) : (
            <IconButton
              icon={{ name: 'arrow-down' }}
              variant="floating"
              accessibilityLabel={t('list.toNewest')}
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              testID="to-newest"
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, overflow: 'hidden' },
  content: { paddingVertical: spacing.xs },
  day: { alignItems: 'center', paddingVertical: spacing.sm },
  dayText: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
  cardRow: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, gap: 2 },
  failedRow: { alignItems: 'flex-end', paddingHorizontal: spacing.md },
  earlier: { alignItems: 'center', paddingVertical: spacing.sm },
  toNewest: { position: 'absolute', end: spacing.md, bottom: spacing.sm },
});
