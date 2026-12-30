import * as Linking from 'expo-linking';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';

import { Text, useConfirm, useToast } from '@/components/ui';
import type { ColorTokens } from '@/theme/tokens';

import { linkHost, openableUrl, splitLinks } from './safety';

export interface MessageTextProps {
  text: string;
  color: keyof ColorTokens;
  /** Colour of link text (on a lapis bubble links stay readable). */
  linkColor: keyof ColorTokens;
}

/**
 * Message text with links as plain, underlined text. A tap asks first (the address is shown, never
 * opened automatically).
 */
export function MessageText({ text, color, linkColor }: MessageTextProps) {
  const { t } = useTranslation('chat');
  const confirm = useConfirm();
  const toast = useToast();
  const parts = splitLinks(text);

  const open = async (link: string) => {
    const url = openableUrl(link);
    if (!url) return;
    const ok = await confirm({ title: t('link.title'), message: t('link.message', { host: linkHost(link) }), confirmLabel: t('link.open') });
    if (!ok) return;
    try {
      await Linking.openURL(url);
    } catch {
      toast.show({ message: t('link.failed'), tone: 'danger' });
    }
  };

  return (
    <Text variant="body" color={color} selectable={Platform.OS !== 'android'} style={{ writingDirection: 'auto' }}>
      {parts.map((part, i) =>
        part.type === 'link' ? (
          <Text
            key={i}
            variant="body"
            color={linkColor}
            weight="600"
            accessibilityRole="link"
            accessibilityHint={t('link.title')}
            onPress={() => void open(part.value)}
            style={{ textDecorationLine: 'underline' }}
          >
            {part.value}
          </Text>
        ) : (
          part.value
        ),
      )}
    </Text>
  );
}
