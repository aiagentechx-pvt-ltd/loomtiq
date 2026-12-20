import { Pressable, View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { SUBTITLE_FONT_SIZE, TITLE_FONT_SIZE, iconGlyphStyle } from './floor-frame-styles';
import type { floorFrameStyles } from './floor-frame-styles';

export interface FloorLeading {
  kind: 'menu' | 'back';
  onPress: () => void;
}

export interface FloorTrailing {
  labelKey: MessageKey;
  /** Drawn in the button, such as the number of notifications. */
  count?: number;
  onPress?: () => void;
  /** Turns the button off and is read out as its hint. */
  offReasonKey?: MessageKey;
}

const LEADING_GLYPH = { menu: '\u2630', back: '\u2190' } as const;
const LEADING_LABEL = { menu: 'floor.frame.openMenu', back: 'floor.frame.back' } as const;

interface FloorHeaderProps {
  styles: ReturnType<typeof floorFrameStyles>;
  titleKey: MessageKey;
  titleValues?: MessageValues;
  subtitleKey?: MessageKey;
  subtitleValues?: MessageValues;
  leading?: FloorLeading;
  trailing?: FloorTrailing;
}

/** The header: a leading button, the title with its subtitle, and a trailing button with a count. */
export function FloorHeader({
  styles,
  titleKey,
  titleValues,
  subtitleKey,
  subtitleValues,
  leading,
  trailing,
}: FloorHeaderProps) {
  const { chrome, t } = useMobileUi();
  const offReasonKey = trailing?.offReasonKey;
  const trailingPressable = trailing?.onPress !== undefined && offReasonKey === undefined;

  return (
    <View style={styles.appBar}>
      {leading !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(LEADING_LABEL[leading.kind])}
          onPress={leading.onPress}
          style={styles.iconButton}
        >
          <KitText style={{ ...iconGlyphStyle, color: chrome.textActive }}>
            {LEADING_GLYPH[leading.kind]}
          </KitText>
        </Pressable>
      )}
      <View style={styles.titleBlock}>
        <KitText
          accessibilityRole="header"
          style={{ fontSize: TITLE_FONT_SIZE, fontWeight: '900', color: chrome.textActive }}
        >
          {t(titleKey, titleValues)}
        </KitText>
        {subtitleKey !== undefined && (
          <KitText style={{ fontSize: SUBTITLE_FONT_SIZE, color: chrome.text }}>
            {t(subtitleKey, subtitleValues)}
          </KitText>
        )}
      </View>
      {trailing !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(trailing.labelKey)}
          accessibilityState={{ disabled: !trailingPressable }}
          accessibilityHint={offReasonKey === undefined ? undefined : t(offReasonKey)}
          disabled={!trailingPressable}
          onPress={trailing.onPress}
          style={styles.iconButton}
        >
          <KitText style={{ ...iconGlyphStyle, color: chrome.textActive }}>
            {trailing.count ?? ''}
          </KitText>
        </Pressable>
      )}
    </View>
  );
}
