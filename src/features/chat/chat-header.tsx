import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar, AvatarStack, Icon, IconButton, Text } from '@/components/ui';
import { useFormat } from '@/i18n/format';
import type { ChatThread, ID, LanguageCode, Trip } from '@/services/types';
import { useTheme } from '@/theme';
import { layout, radius, spacing } from '@/theme/tokens';
import { haptic } from '@/utils/haptics';

import { memberNames, otherPerson, othersIn, profileName } from './names';
import { tripRoute, tripWhen } from './trip-context';

export interface ChatHeaderProps {
  thread: ChatThread | undefined;
  title: string;
  myId: ID | null | undefined;
  language: LanguageCode;
  typing: boolean;
  onBack: () => void;
  onProfile: () => void;
  onMenu: () => void;
}

export function ChatHeader({ thread, title, myId, language, typing, onBack, onProfile, onMenu }: ChatHeaderProps) {
  const { t } = useTranslation('chat');
  const { t: tc } = useTranslation('common');
  const f = useFormat();
  const theme = useTheme();
  const other = thread ? otherPerson(thread, myId) : undefined;
  const people = thread ? othersIn(thread, myId).map((p) => ({ name: profileName(p, language), color: p.avatarColor, uri: p.avatarUrl })) : [];

  let subtitle: string | null = null;
  if (typing) subtitle = t('header.typing');
  else if (other) subtitle = f.join([other.isDriver ? t('header.driver') : t('header.rider'), other.driverVerified ? t('header.verified') : null]);
  else if (thread) subtitle = memberNames(thread, myId, language, (p) => p.join(f.language === 'en' ? ', ' : '، '));

  return (
    <View style={[styles.bar, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.border }]}>
      <IconButton icon={{ name: 'chevron-back' }} variant="plain" flipInRTL onPress={onBack} accessibilityLabel={tc('actions.back')} />
      <Pressable
        onPress={() => {
          haptic('selection');
          onProfile();
        }}
        accessibilityRole="button"
        accessibilityLabel={t('header.openProfile', { name: title })}
        disabled={!thread}
        style={styles.who}
        testID="chat-header-profile"
      >
        {other ? (
          <Avatar name={title} color={other.avatarColor} uri={other.avatarUrl} size={40} verified={other.driverVerified} />
        ) : people.length ? (
          <AvatarStack people={people} size={34} max={3} />
        ) : null}
        <View style={styles.text}>
          <Text variant="bodyStrong" numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" color={typing ? 'primary' : 'textSecondary'} weight={typing ? '600' : '400'} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <IconButton icon={{ name: 'ellipsis-vertical' }} variant="plain" onPress={onMenu} accessibilityLabel={t('header.menu')} disabled={!thread} testID="chat-menu" />
    </View>
  );
}

/** What the chat is about: when, where to where. Tap opens the trip. */
export function TripBanner({ trip }: { trip: Trip }) {
  const { t } = useTranslation('chat');
  const f = useFormat();
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/trips/[id]', params: { id: trip.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${tripWhen(trip, f)}. ${tripRoute(trip, t)}. ${t('trip.view')}`}
      style={({ pressed }) => [styles.banner, { backgroundColor: pressed ? theme.colors.primarySoft : theme.colors.surface, borderColor: theme.colors.border }]}
      testID="trip-banner"
    >
      <Icon name="car" size={20} color="primary" />
      <View style={styles.text}>
        <Text variant="callout" weight="700" numberOfLines={1}>
          {tripWhen(trip, f)}
        </Text>
        <Text variant="caption" color="textSecondary" numberOfLines={1}>
          {tripRoute(trip, t)}
        </Text>
      </View>
      <Icon name="chevron-forward" size={18} color="textTertiary" flipInRTL />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: spacing.xxs, gap: spacing.xxs, borderBottomWidth: StyleSheet.hairlineWidth },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: layout.minTouch },
  text: { flex: 1, gap: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: layout.minTouch,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
});
