import { View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import type { ToneName } from '@loomtiq/tokens';
import { useMobileUi, type MobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

/** A tone from `colours.tones`, or `neutral` for a grey tag such as "Weight pending". */
export type StatusTagTone = ToneName | 'neutral';

export interface StatusTagProps {
  tone: StatusTagTone;
  /** The status word. A colour never stands alone, so the words are required. */
  labelKey: MessageKey;
  values?: MessageValues;
}

const TAG_PADDING_BLOCK = 3;
const TAG_PADDING_INLINE = 10;
const TAG_RADIUS = 999;
const TAG_SIZE = 12;

function tagColours({ colours }: MobileUi, tone: StatusTagTone) {
  if (tone === 'neutral') {
    return { fill: colours.muted, text: colours.secondary };
  }
  const shades = colours.tones[tone];
  return { fill: shades.soft, text: shades.strong };
}

/** A small pill with a status word on one line, in the tone's soft fill and strong text. */
export function StatusTag({ tone, labelKey, values }: StatusTagProps) {
  const ui = useMobileUi();
  const { fill, text } = tagColours(ui, tone);
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingVertical: TAG_PADDING_BLOCK,
        paddingHorizontal: TAG_PADDING_INLINE,
        borderRadius: TAG_RADIUS,
        backgroundColor: fill,
      }}
    >
      <KitText numberOfLines={1} style={{ fontSize: TAG_SIZE, fontWeight: '900', color: text }}>
        {ui.t(labelKey, values)}
      </KitText>
    </View>
  );
}
