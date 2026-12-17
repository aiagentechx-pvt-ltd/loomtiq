import { StyleSheet, Text, type TextProps } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';

/**
 * A `Text` that draws in the chosen language's font. The style's weight picks the face, because a
 * custom font on Android is a separate family per weight and ignores `fontWeight`.
 */
export function KitText({ style, ...textProps }: TextProps) {
  const { fontFamily } = useMobileUi();
  const { fontWeight, ...otherStyle } = StyleSheet.flatten(style) ?? {};
  return <Text {...textProps} style={[otherStyle, { fontFamily: fontFamily(fontWeight) }]} />;
}
