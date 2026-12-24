import { toSVG } from 'bwip-js/browser';
import { useMemo } from 'react';
import { InlineAlert } from '../components/feedback';
import { useMessages } from '../provider/use-ui';

const DEFAULT_WIDTH = 240;
/** The printable ASCII characters, which every Code 128 reader decodes the same way. */
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;
/** Code 128 asks for a quiet zone of ten bars' width; one bar is two units wide at bwip-js's default scale. */
const QUIET_ZONE_UNITS = 10;
/** Bars stay black on white in both schemes: a reader needs the contrast, not the theme. */
const BAR_COLOUR = '000000';
const PAPER_COLOUR = 'FFFFFF';

export interface BarcodeProps {
  /** The text to encode. Printable ASCII only. */
  value: string;
  /** Width in pixels; the height follows. */
  width?: number;
}

/**
 * The Code 128 barcode of a value, drawn as an SVG with black bars on a white quiet zone. A value
 * Code 128 cannot hold shows an alert and draws nothing.
 */
export function Barcode({ value, width = DEFAULT_WIDTH }: BarcodeProps) {
  const t = useMessages();
  const markup = useMemo(
    () =>
      PRINTABLE_ASCII.test(value)
        ? toSVG({
            bcid: 'code128',
            text: value,
            paddingwidth: QUIET_ZONE_UNITS,
            barcolor: BAR_COLOUR,
            backgroundcolor: PAPER_COLOUR,
          })
        : null,
    [value],
  );

  if (markup === null) {
    return (
      <InlineAlert
        tone="error"
        title={t('barcode.error.title')}
        description={t('barcode.error.unsupported', { value })}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={value}
      style={{ display: 'block', width, lineHeight: 0, background: `#${PAPER_COLOUR}` }}
      // The library draws the bars as SVG shapes; the value itself is never in the markup.
      // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
