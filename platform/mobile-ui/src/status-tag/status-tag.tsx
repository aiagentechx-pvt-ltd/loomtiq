import { View } from 'react-native';
import type { ToneName } from '@loomtiq/tokens';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

export interface StatusTagProps {
  tone: ToneName;
  /** The tag's words, already written out. A colour never stands alone, so the text is required. */
  text: string;
}

const TAG_PADDING_BLOCK = 3;
const TAG_PADDING_INLINE = 10;
const TAG_RADIUS = 999;
const TAG_SIZE = 12;

/** A small pill with a status word, coloured from the tone's soft, border and strong shades. */
export function StatusTag({ tone, text }: StatusTagProps) {
  const { colours } = useMobileUi();
  const shades = colours.tones[tone];
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingVertical: TAG_PADDING_BLOCK,
        paddingHorizontal: TAG_PADDING_INLINE,
        borderRadius: TAG_RADIUS,
        borderWidth: 1,
        backgroundColor: shades.soft,
        borderColor: shades.border,
      }}
    >
      <KitText style={{ fontSize: TAG_SIZE, fontWeight: '900', color: shades.strong }}>
        {text}
      </KitText>
    </View>
  );
}
