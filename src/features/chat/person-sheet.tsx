import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Avatar, Rating, Sheet, Text } from '@/components/ui';
import type { LanguageCode, PublicProfile } from '@/services/types';
import { spacing } from '@/theme/tokens';

import { profileName } from './names';

/** A short profile for people who are not drivers (drivers open their driver page instead). */
export function PersonSheet({ person, language, onClose }: { person: PublicProfile | null; language: LanguageCode; onClose: () => void }) {
  const { t } = useTranslation('chat');
  return (
    <Sheet visible={person != null} onClose={onClose} snap="auto" title={person ? profileName(person, language) : undefined}>
      {person ? (
        <View style={styles.body}>
          <Avatar name={profileName(person, language)} color={person.avatarColor} uri={person.avatarUrl} size={88} verified={person.driverVerified} />
          <Text variant="callout" color="textSecondary">
            {t('header.rider')}
          </Text>
          <Rating value={person.rating} count={person.ratingCount} />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.md },
});
