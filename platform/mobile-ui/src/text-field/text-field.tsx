import { TextInput, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const FIELD_GAP = 6;
const FIELD_RADIUS = 14;
const FIELD_BORDER = 2;
const FIELD_PADDING_INLINE = 14;
const FIELD_FONT_SIZE = 16;
const FIELD_FONT_WEIGHT = '700';
const SUPPORT_FONT_SIZE = 13;

export interface TextFieldProps {
  labelKey: MessageKey;
  /** What the person has typed so far, kept by the screen. */
  text: string;
  onChangeText: (text: string) => void;
  /** The most characters the field takes. */
  limit: number;
  /** What is wrong with the text, shown under the field. */
  errorKey?: MessageKey;
}

/**
 * One line of free text with its label, how much of its limit is used, and its error. Enter does
 * not submit it: a handheld scanner types a code and Enter into whichever field has the focus.
 */
export function TextField({ labelKey, text, onChangeText, limit, errorKey }: TextFieldProps) {
  const { colours, density, fontFamily, t } = useMobileUi();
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
        style={{
          minHeight: density.controlHeight,
          paddingHorizontal: FIELD_PADDING_INLINE,
          borderRadius: FIELD_RADIUS,
          borderWidth: FIELD_BORDER,
          borderColor: errorKey === undefined ? colours.controlBorder : colours.negative,
          backgroundColor: colours.surface,
          fontSize: FIELD_FONT_SIZE,
          fontFamily: fontFamily(FIELD_FONT_WEIGHT),
          color: colours.text,
        }}
      />
      {errorKey !== undefined && (
        <KitText
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ ...supportStyle, color: colours.negative }}
        >
          {t(errorKey)}
        </KitText>
      )}
      <KitText style={supportStyle}>
        {t('floor.textField.count', { count: text.length, limit })}
      </KitText>
    </View>
  );
}
