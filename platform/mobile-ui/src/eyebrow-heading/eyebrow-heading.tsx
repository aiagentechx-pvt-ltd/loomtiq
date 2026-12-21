import type { MessageKey } from '@loomtiq/i18n';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const HEADING_SIZE = 11;
const HEADING_WEIGHT = '900';
const HEADING_SPACING = 0.77;

export interface EyebrowHeadingProps {
  messageKey: MessageKey;
}

/** The small capitalised heading that sits over a block, such as "Recent on this device". */
export function EyebrowHeading({ messageKey }: EyebrowHeadingProps) {
  const { colours, t } = useMobileUi();
  return (
    <KitText
      accessibilityRole="header"
      style={{
        fontSize: HEADING_SIZE,
        fontWeight: HEADING_WEIGHT,
        letterSpacing: HEADING_SPACING,
        textTransform: 'uppercase',
        color: colours.secondary,
      }}
    >
      {t(messageKey)}
    </KitText>
  );
}
