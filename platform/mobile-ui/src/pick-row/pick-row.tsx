import { Pressable } from 'react-native';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { SplitRow } from '../split-row/split-row';
import { StatusTag, type StatusTagProps } from '../status-tag/status-tag';

const ROW_RADIUS = 14;
const ROW_BORDER = 1.5;
const ROW_PADDING_VERTICAL = 8;
const ROW_PADDING_HORIZONTAL = 14;
const TEXT_SIZE = 16;
const SUPPORT_SIZE = 13;
const NOTE_SIZE = 12;

export interface PickRowProps {
  /** Data, such as a scanned code: shown as it is, not translated. */
  text: string;
  supportText?: string;
  /** A third, smaller line, such as the documents of a gate pass. */
  noteText?: string;
  /** The state of the record, drawn at the end of the first line. */
  tag?: StatusTagProps;
  onPress: () => void;
}

/** A row of at least 56px that shows one data value, such as a scanned match, for the person to pick. */
export function PickRow({ text, supportText, noteText, tag, onPress }: PickRowProps) {
  const { colours, density, t } = useMobileUi();
  const tagText = tag === undefined ? undefined : t(tag.labelKey, tag.values);
  const spokenDetails = [tagText, supportText, noteText].filter((part) => part !== undefined);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={spokenDetails.length === 0 ? undefined : spokenDetails.join(', ')}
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
      <SplitRow
        left={
          <KitText style={{ fontSize: TEXT_SIZE, fontWeight: '900', color: colours.text }}>
            {text}
          </KitText>
        }
        right={tag === undefined ? undefined : <StatusTag {...tag} />}
      />
      {supportText === undefined ? null : (
        <KitText style={{ fontSize: SUPPORT_SIZE, color: colours.secondary }}>
          {supportText}
        </KitText>
      )}
      {noteText === undefined ? null : (
        <KitText style={{ fontSize: NOTE_SIZE, color: colours.secondary }}>{noteText}</KitText>
      )}
    </Pressable>
  );
}
