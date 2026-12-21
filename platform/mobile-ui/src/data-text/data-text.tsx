import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

export type DataTextSize = 'standard' | 'small';

export interface DataTextProps {
  /** A value from the data, such as an item name or a date: shown as it is, not translated. */
  text: string;
  size?: DataTextSize;
}

const TEXT_SIZE = 15;
const SMALL_TEXT_SIZE = 12;

/** A value from the data in the chosen language's font; the small size is for dates and notes. */
export function DataText({ text, size = 'standard' }: DataTextProps) {
  const { colours } = useMobileUi();
  const small = size === 'small';
  return (
    <KitText
      style={{
        fontSize: small ? SMALL_TEXT_SIZE : TEXT_SIZE,
        fontWeight: '400',
        color: small ? colours.secondary : colours.text,
      }}
    >
      {text}
    </KitText>
  );
}
