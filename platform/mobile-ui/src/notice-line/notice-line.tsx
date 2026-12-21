import { View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { ShieldGlyph } from '../glyphs/glyphs';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

const NOTICE_GAP = 8;
const NOTICE_FONT_SIZE = 12;
const NOTICE_LINE_HEIGHT = NOTICE_FONT_SIZE * 1.4;

export interface NoticeLineProps {
  messageKey: MessageKey;
  values?: MessageValues;
}

/** A small reassurance under the actions, led by the shield glyph. */
export function NoticeLine({ messageKey, values }: NoticeLineProps) {
  const { colours, t } = useMobileUi();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: NOTICE_GAP }}>
      <View style={{ marginTop: 1 }}>
        <ShieldGlyph />
      </View>
      <KitText
        style={{
          flex: 1,
          fontSize: NOTICE_FONT_SIZE,
          fontWeight: '600',
          lineHeight: NOTICE_LINE_HEIGHT,
          color: colours.secondary,
        }}
      >
        {t(messageKey, values)}
      </KitText>
    </View>
  );
}
