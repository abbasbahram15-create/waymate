import { Platform, type TextStyle } from 'react-native';

/**
 * Chrome draws its focus ring around a text input even with `outlineWidth: 0` (its default style is `auto`).
 * The kit's fields draw their own focus border, so web inputs in this feature switch the ring off.
 * `outlineStyle: 'none'` exists in react-native-web but is missing from React Native's style types.
 */
export const noWebOutline: TextStyle = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : {};
