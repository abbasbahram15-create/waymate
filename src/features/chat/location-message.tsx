import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Button, Icon, Text } from '@/components/ui';
import type { ChatMessage } from '@/services/types';
import { useTheme } from '@/theme';
import { radius, spacing } from '@/theme/tokens';

/** A shared location in the thread, with a way to navigate there (`/navigate` params: ARCHITECTURE §10.1). */
export function LocationMessage({ message, isMine }: { message: ChatMessage; isMine: boolean }) {
  const { t } = useTranslation('chat');
  const theme = useTheme();
  const place = message.location;
  if (!place) return null;
  const label = place.label || t('location.title');
  const { latitude, longitude } = place.location;

  return (
    <View
      style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }, isMine ? styles.mine : styles.theirs]}
      testID={`location-${message.id}`}
    >
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: theme.colors.primarySoft }]}>
          <Icon name="location" size={20} color="primary" />
        </View>
        <View style={styles.text}>
          <Text variant="caption" color="textSecondary" weight="600">
            {t('location.title')}
          </Text>
          <Text variant="bodyStrong" numberOfLines={2}>
            {label}
          </Text>
        </View>
      </View>
      <Button
        title={t('location.show')}
        variant="secondary"
        size="sm"
        icon={{ name: 'navigate' }}
        onPress={() => router.push({ pathname: '/navigate', params: { to: `${latitude},${longitude}`, toName: label } })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, padding: spacing.md, gap: spacing.sm, width: 280, maxWidth: '88%' },
  mine: { alignSelf: 'flex-end' },
  theirs: { alignSelf: 'flex-start' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
});
