import { Pressable, View } from 'react-native';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { SUBTITLE_FONT_SIZE, iconGlyphStyle } from './floor-frame-styles';
import type { floorFrameStyles } from './floor-frame-styles';

export interface FloorLeading {
  kind: 'menu' | 'back';
  onPress: () => void;
}

export interface FloorTrailing {
  labelKey: MessageKey;
  /** Drawn in the button, such as the number of notifications. */
  count?: number;
  /** Drawn in the button in place of a count: the mockups' pause "II" or a resume triangle. */
  glyph?: 'pause' | 'resume';
  onPress?: () => void;
  /** Turns the button off and is read out as its hint. */
  offReasonKey?: MessageKey;
}

// The back glyph is the mockups' single angle quotation mark.
const LEADING_GLYPH = { menu: '\u2630', back: '\u2039' } as const;
/** A trailing button with no action and no reason of its own still says why it is off (N10). */
const NO_ACTION_REASON: MessageKey = 'floor.off.notBuilt';
// The variation selector keeps Android from drawing the triangle as a colour emoji.
const TRAILING_GLYPH = { pause: 'II', resume: '\u25b6\ufe0e' } as const;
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
  const { chrome, density, t } = useMobileUi();
  const glyph = { ...iconGlyphStyle, fontSize: density.fontSize };

  return (
    <View style={styles.appBar}>
      {leading !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(LEADING_LABEL[leading.kind])}
          onPress={leading.onPress}
          style={styles.iconButton}
        >
          <KitText style={{ ...glyph, color: chrome.textActive }}>
            {LEADING_GLYPH[leading.kind]}
          </KitText>
        </Pressable>
      )}
      <View style={styles.titleBlock}>
        <KitText
          accessibilityRole="header"
          style={{ fontSize: density.fontSize, fontWeight: '900', color: chrome.textActive }}
        >
          {t(titleKey, titleValues)}
        </KitText>
        {subtitleKey !== undefined && (
          <KitText style={{ fontSize: SUBTITLE_FONT_SIZE, color: chrome.text }}>
            {t(subtitleKey, subtitleValues)}
          </KitText>
        )}
      </View>
      {trailing !== undefined && <TrailingButton styles={styles} trailing={trailing} />}
    </View>
  );
}

/** The trailing button: drawn muted and not pressable when it is off, saying why. */
function TrailingButton({
  styles,
  trailing,
}: {
  styles: ReturnType<typeof floorFrameStyles>;
  trailing: FloorTrailing;
}) {
  const { chrome, density, t } = useMobileUi();
  const offReasonKey =
    trailing.offReasonKey ?? (trailing.onPress === undefined ? NO_ACTION_REASON : undefined);
  const trailingPressable = offReasonKey === undefined;
  const glyph = { ...iconGlyphStyle, fontSize: density.fontSize };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(trailing.labelKey)}
      accessibilityState={{ disabled: !trailingPressable }}
      accessibilityHint={offReasonKey === undefined ? undefined : t(offReasonKey)}
      accessibilityValue={
        trailing.count === undefined ? undefined : { text: String(trailing.count) }
      }
      disabled={!trailingPressable}
      onPress={trailing.onPress}
      // A turned-off button is drawn muted, so it does not look like one that works.
      style={trailingPressable ? styles.iconButton : [styles.iconButton, styles.iconButtonOff]}
    >
      <KitText style={{ ...glyph, color: trailingPressable ? chrome.textActive : chrome.disabled }}>
        {trailing.glyph === undefined ? (trailing.count ?? '') : TRAILING_GLYPH[trailing.glyph]}
      </KitText>
    </Pressable>
  );
}
