import { Pressable } from 'react-native';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const ROW_RADIUS = 14;
const ROW_BORDER = 1.5;
const ROW_PADDING_VERTICAL = 8;
const ROW_PADDING_HORIZONTAL = 14;
const TEXT_SIZE = 16;
const SUPPORT_SIZE = 13;

export interface PickRowProps {
  /** Data, such as a scanned code: shown as it is, not translated. */
  text: string;
  supportText?: string;
  onPress: () => void;
}

/** A 56px row that shows one data value, such as a scanned match, for the person to pick. */
export function PickRow({ text, supportText, onPress }: PickRowProps) {
  const { colours, density } = useMobileUi();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={supportText}
      onPress={onPress}
      style={{
        minHeight: density.controlHeightLG,
        justifyContent: 'center',
        paddingVertical: ROW_PADDING_VERTICAL,
        paddingHorizontal: ROW_PADDING_HORIZONTAL,
        borderRadius: ROW_RADIUS,
        borderWidth: ROW_BORDER,
        borderColor: colours.controlBorder,
        backgroundColor: colours.surface,
      }}
    >
      <KitText style={{ fontSize: TEXT_SIZE, fontWeight: '900', color: colours.text }}>
        {text}
      </KitText>
      {supportText === undefined ? null : (
        <KitText style={{ fontSize: SUPPORT_SIZE, color: colours.secondary }}>
          {supportText}
        </KitText>
      )}
    </Pressable>
  );
}
