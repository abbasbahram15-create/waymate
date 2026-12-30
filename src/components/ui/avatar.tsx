import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useFormat } from '@/i18n/format';
import { useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './text';

export interface AvatarProps {
  name: string;
  /** Background behind the initials: one of `tokens.avatarColors`. */
  color: string;
  uri?: string | null;
  size?: number;
  verified?: boolean;
  /** Ring colour separating overlapping avatars (defaults to the surface colour). */
  ringColor?: string;
  style?: StyleProp<ViewStyle>;
}

const ARABIC_SCRIPT = /[؀-ۿ]/;
/** Sorani writes a word-initial vowel on the carrier «ئ»; these are the vowel letters that follow it. */
const CARRIED_VOWEL = /^[اەێۆوی]$/;

/**
 * "Ahmed Kareem" → "AK"; Arabic-script names show their first letter only (joined letters read oddly),
 * except names starting with the Kurdish vowel carrier: «ئارام» → «ئا», «ئەحمەد» → «ئە» (a bare «ئ»
 * would be the same for all of them).
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const letters = Array.from(words[0]);
  const first = letters[0] ?? '';
  const second = letters[1] ?? '';
  if (first === 'ئ' && CARRIED_VOWEL.test(second)) return first + second;
  if (ARABIC_SCRIPT.test(first) || words.length === 1) return first.toLocaleUpperCase();
  const last = Array.from(words[words.length - 1])[0] ?? '';
  return `${first}${last}`.toLocaleUpperCase();
}

export function Avatar({ name, color, uri, size = 40, verified = false, ringColor, style }: AvatarProps) {
  const theme = useTheme();
  const { t } = useTranslation('common');
  const badge = Math.max(14, Math.round(size * 0.36));
  const ring = ringColor ?? theme.colors.surface;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={verified ? t('a11y.verifiedName', { name }) : name}
      style={[{ width: size, height: size }, style]}
    >
      <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} accessible={false} />
        ) : (
          <Text
            weight="700"
            style={[styles.initials, { color: theme.colors.onPrimary, fontSize: Math.round(size * 0.4), lineHeight: Math.round(size * 0.5) }]}
            maxFontSizeMultiplier={1}
          >
            {initialsOf(name)}
          </Text>
        )}
      </View>
      {verified && (
        <View
          style={[
            styles.verified,
            { width: badge, height: badge, borderRadius: badge / 2, backgroundColor: theme.colors.success, borderColor: ring },
          ]}
        >
          <Icon name="checkmark" size={Math.round(badge * 0.62)} color={theme.colors.onPrimary} />
        </View>
      )}
    </View>
  );
}

export interface AvatarStackProps {
  people: { name: string; color: string; uri?: string | null }[];
  size?: number;
  /** Avatars shown before "+N". */
  max?: number;
  ringColor?: string;
  style?: StyleProp<ViewStyle>;
}

export function AvatarStack({ people, size = 32, max = 3, ringColor, style }: AvatarStackProps) {
  const theme = useTheme();
  const f = useFormat();
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  const ring = ringColor ?? theme.colors.surface;
  const overlap = -Math.round(size * 0.3);
  const outer = size + 4;

  return (
    <View style={[styles.stack, style]} accessible accessibilityLabel={people.map((p) => p.name).join(', ')}>
      {shown.map((person, i) => (
        <View
          key={`${person.name}-${i}`}
          style={[styles.ring, { marginStart: i === 0 ? 0 : overlap, width: outer, height: outer, borderRadius: outer / 2, backgroundColor: ring }]}
        >
          <Avatar name={person.name} color={person.color} uri={person.uri} size={size} />
        </View>
      ))}
      {extra > 0 && (
        <View
          style={[styles.ring, { marginStart: overlap, width: outer, height: outer, borderRadius: outer / 2, backgroundColor: ring }]}
        >
          <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.surfaceAlt }]}>
            <Text variant="caption" weight="700" color="textSecondary" maxFontSizeMultiplier={1}>
              {`+${f.number(extra)}`}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initials: { textAlign: 'center' },
  verified: {
    position: 'absolute',
    bottom: -1,
    end: -1,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stack: { flexDirection: 'row', alignItems: 'center' },
  ring: { alignItems: 'center', justifyContent: 'center' },
});
