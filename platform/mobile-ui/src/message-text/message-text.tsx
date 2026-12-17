import { Text, type TextStyle } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { useMobileUi, type MobileUi } from '../provider/mobile-ui-provider';

export type MessageTextVariant = 'title' | 'body' | 'support';

export interface MessageTextProps {
  messageKey: MessageKey;
  values?: MessageValues;
  variant?: MessageTextVariant;
}

const TITLE_FONT_SCALE = 1.33;
const SUPPORT_FONT_SCALE = 0.67;

function variantStyle({ colours, density }: MobileUi, variant: MessageTextVariant): TextStyle {
  if (variant === 'title') {
    return {
      fontSize: Math.round(density.fontSize * TITLE_FONT_SCALE),
      fontWeight: '900',
      color: colours.text,
    };
  }
  if (variant === 'support') {
    return {
      fontSize: Math.round(density.fontSize * SUPPORT_FONT_SCALE),
      color: colours.secondary,
    };
  }
  return { fontSize: density.fontSize, color: colours.text };
}

/** A line of catalogue text sized for the floor: a title, a body line or a small support line. */
export function MessageText({ messageKey, values, variant = 'body' }: MessageTextProps) {
  const ui = useMobileUi();
  return (
    <Text
      accessibilityRole={variant === 'title' ? 'header' : undefined}
      style={variantStyle(ui, variant)}
    >
      {ui.t(messageKey, values)}
    </Text>
  );
}
