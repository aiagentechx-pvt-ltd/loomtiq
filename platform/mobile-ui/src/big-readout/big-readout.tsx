import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

export type BigReadoutSize = 'standard' | 'large';

export interface BigReadoutProps {
  /** The code or number to read at a glance, already written out. */
  text: string;
  size?: BigReadoutSize;
}

export const BIG_READOUT_SIZES = { standard: 24, large: 36 } as const;
const LINE_HEIGHT_SCALE = 1.15;

/** A code or count in the big type of the mockups: 24 normally, 36 where the screen has room. */
export function BigReadout({ text, size = 'standard' }: BigReadoutProps) {
  const { colours } = useMobileUi();
  const fontSize = BIG_READOUT_SIZES[size];
  return (
    <KitText
      style={{
        fontSize,
        lineHeight: Math.round(fontSize * LINE_HEIGHT_SCALE),
        fontWeight: '900',
        color: colours.text,
      }}
    >
      {text}
    </KitText>
  );
}
