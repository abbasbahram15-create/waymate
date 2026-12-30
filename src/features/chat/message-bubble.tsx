import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { ChatMessage } from '@/services/types';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

import { MessageText } from './message-text';

export interface MessageBubbleProps {
  message: ChatMessage;
  isMine: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  /** Group chats: the sender's name above the first bubble of a run. */
  senderName?: string;
  onRetry?: (clientId: string) => void;
}

const TIGHT = 4;

/** A text message. Mine: lapis, at the end edge. Theirs: surface, at the start edge (mirrors in RTL). */
export function MessageBubble({ message, isMine, isFirstInGroup, isLastInGroup, senderName, onRetry }: MessageBubbleProps) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const theme = useTheme();
  const failed = message.status === 'failed';
  const sending = message.status === 'sending';
  const time = f.clock(message.createdAt);

  // Corners next to a neighbour of the same run are tight, so a run reads as one stack.
  const sideTop = isFirstInGroup ? radius.xl : TIGHT;
  const sideBottom = isLastInGroup ? radius.xl : TIGHT;
  const corners = isMine
    ? { borderTopStartRadius: radius.xl, borderBottomStartRadius: radius.xl, borderTopEndRadius: sideTop, borderBottomEndRadius: sideBottom }
    : { borderTopEndRadius: radius.xl, borderBottomEndRadius: radius.xl, borderTopStartRadius: sideTop, borderBottomStartRadius: sideBottom };

  const bubble = (
    <View
      style={[
        styles.bubble,
        corners,
        isMine
          ? { backgroundColor: theme.colors.primary, opacity: sending ? 0.75 : 1 }
          : { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
        failed && { backgroundColor: theme.colors.dangerSoft, borderWidth: 1, borderColor: theme.colors.danger },
      ]}
    >
      <MessageText
        text={message.text ?? ''}
        color={failed ? 'text' : isMine ? 'onPrimary' : 'text'}
        linkColor={failed ? 'danger' : isMine ? 'onPrimary' : 'primary'}
      />
    </View>
  );

  const a11y = `${isMine ? t('message.you') : t('message.from', { name: senderName ?? '' })}: ${message.text ?? ''}. ${failed ? t('status.failedA11y') : t('message.sentAt', { time })}`;

  return (
    <View style={[styles.row, isMine ? styles.mine : styles.theirs, { marginTop: isFirstInGroup ? spacing.xs : 2 }]}>
      {senderName && isFirstInGroup && !isMine ? (
        <Text variant="caption" color="textSecondary" weight="600" style={styles.sender}>
          {senderName}
        </Text>
      ) : null}
      {failed && onRetry ? (
        <Pressable
          onPress={() => onRetry(message.clientId ?? message.id)}
          accessibilityRole="button"
          accessibilityLabel={a11y}
          testID={`retry-${message.clientId ?? message.id}`}
          style={styles.maxWidth}
        >
          {bubble}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={a11y} style={styles.maxWidth}>
          {bubble}
        </View>
      )}
      {failed && onRetry ? (
        <Pressable
          onPress={() => onRetry(message.clientId ?? message.id)}
          accessibilityRole="button"
          accessibilityLabel={t('status.failedA11y')}
          style={styles.meta}
          hitSlop={8}
        >
          <Icon name="refresh-circle" size={16} color="danger" />
          <Text variant="caption" color="danger" weight="600">
            {t('status.failed')}
          </Text>
        </Pressable>
      ) : isLastInGroup ? (
        <MessageMeta message={message} isMine={isMine} />
      ) : null}
    </View>
  );
}

/** Time and delivery ticks under the last message of a run. */
export function MessageMeta({ message, isMine }: { message: ChatMessage; isMine: boolean }) {
  const f = useFormat();
  return (
    <View style={styles.meta} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text variant="micro" color="textTertiary">
        {f.clock(message.createdAt)}
      </Text>
      {isMine ? <StatusTicks status={message.status} /> : null}
    </View>
  );
}

function StatusTicks({ status }: { status: ChatMessage['status'] }) {
  if (status === 'sending') return <Icon name="time-outline" size={14} color="textTertiary" />;
  if (status === 'sent') return <Icon name="checkmark" size={15} color="textTertiary" />;
  return <Icon name="checkmark-done" size={16} color={status === 'read' ? 'primary' : 'textTertiary'} />;
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: spacing.md, maxWidth: '100%' },
  mine: { alignItems: 'flex-end' },
  theirs: { alignItems: 'flex-start' },
  maxWidth: { maxWidth: '82%' },
  bubble: { paddingVertical: 10, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  sender: { marginBottom: 2, marginHorizontal: spacing.xs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, marginHorizontal: spacing.xs, minHeight: 20 },
});
