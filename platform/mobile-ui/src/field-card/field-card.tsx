import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi, type MobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

export type FieldCardTone = 'plain' | 'ok' | 'warning' | 'error' | 'accent';

export interface FieldCardProps {
  tone?: FieldCardTone;
  /** The small capitalised heading; a card without one draws none. */
  labelKey?: MessageKey;
  children: ReactNode;
}

const CARD_RADIUS = 16;
const CARD_PADDING = 14;
const CARD_GAP = 8;
const LABEL_SIZE = 11;
const LABEL_SPACING = 0.77;
const BORDER_WIDTH = 1;
/** The mockups draw the target card ("Put it in") with a heavier outline. */
const ACCENT_BORDER_WIDTH = 2;

function toneColours({ colours }: MobileUi, tone: FieldCardTone) {
  const { teal, amber, rose } = colours.tones;
  const byTone = {
    plain: { backgroundColor: colours.surface, borderColor: colours.border },
    ok: { backgroundColor: teal.soft, borderColor: teal.border },
    warning: { backgroundColor: amber.soft, borderColor: amber.border },
    error: { backgroundColor: rose.soft, borderColor: rose.border },
    accent: { backgroundColor: colours.surface, borderColor: colours.primary },
  };
  return byTone[tone];
}

/** A card of the field screens: plain, ok, warning, error, or with an accent border. */
export function FieldCard({ tone = 'plain', labelKey, children }: FieldCardProps) {
  const ui = useMobileUi();
  return (
    <View
      style={{
        gap: CARD_GAP,
        padding: CARD_PADDING,
        borderRadius: CARD_RADIUS,
        borderWidth: tone === 'accent' ? ACCENT_BORDER_WIDTH : BORDER_WIDTH,
        ...toneColours(ui, tone),
      }}
    >
      {labelKey === undefined ? null : (
        <KitText
          style={{
            fontSize: LABEL_SIZE,
            fontWeight: '900',
            letterSpacing: LABEL_SPACING,
            textTransform: 'uppercase',
            color: ui.colours.secondary,
          }}
        >
          {ui.t(labelKey)}
        </KitText>
      )}
      {children}
    </View>
  );
}
