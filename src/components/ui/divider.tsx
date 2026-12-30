import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import { spacing } from '@/theme/tokens';

export interface DividerProps {
  /** Indent from the start edge: `true` = 16, or a number (e.g. to line up with list text after an icon). */
  inset?: boolean | number;
  style?: StyleProp<ViewStyle>;
}

export function Divider({ inset = false, style }: DividerProps) {
  const theme = useTheme();
  const marginStart = inset === true ? spacing.md : typeof inset === 'number' ? inset : 0;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.line, { marginStart, backgroundColor: theme.colors.border }, style]}
    />
  );
}

const styles = StyleSheet.create({
  line: { height: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
});
