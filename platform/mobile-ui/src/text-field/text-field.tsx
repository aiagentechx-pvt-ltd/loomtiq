import { useEffect } from 'react';
import { AccessibilityInfo, TextInput, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { FIELD_BORDER, FIELD_FONT_SIZE, FIELD_RADIUS } from '../scan-dock/scan-dock-styles';

const FIELD_GAP = 6;
const FIELD_PADDING_INLINE = 14;
const FIELD_FONT_WEIGHT = '700';
const SUPPORT_FONT_SIZE = 13;

export interface TextFieldError {
  messageKey: MessageKey;
}

export interface TextFieldProps {
  labelKey: MessageKey;
  /** What the person has typed so far, kept by the screen. */
  text: string;
  onChangeText: (text: string) => void;
  /** The most characters the field takes. */
  limit: number;
  /**
   * What is wrong with the text, shown under the field. Each new object is read out, so keep it in
   * state and set a new one when the same mistake is made again.
   */
  error?: TextFieldError;
}

/**
 * One line of free text with its label, how much of its limit is used, and its error. Enter does
 * not submit it: a handheld scanner types a code and Enter into whichever field has the focus.
 */
export function TextField({ labelKey, text, onChangeText, limit, error }: TextFieldProps) {
  const { colours, density, fontFamily, t } = useMobileUi();
  const errorText = error === undefined ? undefined : t(error.messageKey);
  useEffect(() => {
    if (error !== undefined && errorText !== undefined) {
      AccessibilityInfo.announceForAccessibility(errorText);
    }
  }, [error, errorText]);
  const supportStyle = { fontSize: SUPPORT_FONT_SIZE, color: colours.secondary };
  return (
    <View style={{ gap: FIELD_GAP }}>
      <KitText
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ ...supportStyle, fontWeight: '800' }}
      >
        {t(labelKey)}
      </KitText>
      <TextInput
        value={text}
        onChangeText={onChangeText}
        maxLength={limit}
        accessibilityLabel={t(labelKey)}
        accessibilityHint={errorText}
        style={{
          minHeight: density.controlHeight,
          paddingHorizontal: FIELD_PADDING_INLINE,
          borderRadius: FIELD_RADIUS,
          borderWidth: FIELD_BORDER,
          borderColor: errorText === undefined ? colours.controlBorder : colours.negative,
          backgroundColor: colours.surface,
          fontSize: FIELD_FONT_SIZE,
          fontFamily: fontFamily(FIELD_FONT_WEIGHT),
          color: colours.text,
        }}
      />
      {errorText !== undefined && (
        <KitText accessibilityRole="alert" style={{ ...supportStyle, color: colours.negative }}>
          {errorText}
        </KitText>
      )}
      <KitText style={supportStyle}>
        {t('floor.textField.count', { count: text.length, limit })}
      </KitText>
    </View>
  );
}
