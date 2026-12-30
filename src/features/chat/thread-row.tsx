import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar, AvatarStack, Badge, Icon, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';
import { layout, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';
import type { ChatThread, ID, LanguageCode, Trip } from '@/services/types';

import { messagePreview } from './message-preview';
import { memberNames, otherPerson, othersIn, profileName, threadTitle } from './names';
import { tripRoute, tripWhen } from './trip-context';

export interface ThreadRowProps {
  thread: ChatThread;
  myId: ID | null | undefined;
  language: LanguageCode;
  trip?: Trip;
  muted: boolean;
  onPress: () => void;
  onLongPress: () => void;
}

export function ThreadRow({ thread, myId, language, trip, muted, onPress, onLongPress }: ThreadRowProps) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const theme = useTheme();
  const other = otherPerson(thread, myId);
  const title = threadTitle(thread, myId, language, t, trip ? tripRoute(trip, t) : undefined);
  const preview = messagePreview(thread.lastMessage, myId, t, f);
  const unread = thread.unreadCount;
  const when = trip ? tripWhen(trip, f) : null;
  const subtitle = other ? when : f.join([when, memberNames(thread, myId, language, (p) => p.join(f.language === 'en' ? ', ' : '، '))]);
  const time = thread.lastMessage ? f.relativeTime(thread.lastMessage.createdAt) : '';
  const a11yLabel = f.join([
    unread > 0 ? t('inbox.unreadA11y', { name: title, count: unread, preview }) : `${title}. ${preview}`,
    muted ? t('inbox.mutedA11y') : null,
    time,
  ]);
  const people = othersIn(thread, myId).map((p) => ({ name: profileName(p, language), color: p.avatarColor, uri: p.avatarUrl }));

  return (
    <Pressable
      onPress={() => {
        haptic('selection');
        onPress();
      }}
      onLongPress={() => {
        haptic('medium');
        onLongPress();
      }}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityActions={[{ name: 'longpress', label: t('inbox.actions.open') }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && onLongPress()}
      testID={`thread-${thread.id}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.colors.surfaceAlt }]}
    >
      <View style={styles.avatar}>
        {other ? (
          <Avatar name={profileName(other, language)} color={other.avatarColor} uri={other.avatarUrl} size={52} verified={other.driverVerified} />
        ) : (
          <AvatarStack people={people} size={34} max={2} />
        )}
      </View>
      <View style={styles.text}>
        <View style={styles.titleRow}>
          <Text variant="bodyStrong" weight={unread > 0 ? '700' : '600'} numberOfLines={1} style={styles.title}>
            {title}
          </Text>
          {muted ? <Icon name="notifications-off" size={14} color="textTertiary" /> : null}
          <Text variant="caption" color={unread > 0 ? 'primary' : 'textTertiary'} weight={unread > 0 ? '700' : '400'}>
            {time}
          </Text>
        </View>
        {subtitle ? (
          <Text variant="caption" color="primary" weight="600" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        <View style={styles.previewRow}>
          <Text variant="callout" color={unread > 0 ? 'text' : 'textSecondary'} weight={unread > 0 ? '600' : '400'} numberOfLines={1} style={styles.title}>
            {preview}
          </Text>
          {unread > 0 ? <Badge label={unread} tone={muted ? 'neutral' : 'primary'} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 76,
    paddingVertical: spacing.sm,
    paddingHorizontal: layout.screenPadding,
  },
  avatar: { width: 60, alignItems: 'center' },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { flex: 1 },
});
