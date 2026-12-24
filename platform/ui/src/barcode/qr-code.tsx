import { toSVG } from 'bwip-js/browser';
import { useMemo } from 'react';
import { InlineAlert } from '../components/feedback';
import { useMessages } from '../provider/use-ui';

const DEFAULT_WIDTH = 120;
/** Bars stay black on white in both schemes: a reader needs the contrast, not the theme. */
const MODULE_COLOUR = '000000';
const PAPER_COLOUR = 'FFFFFF';
/** QR capacity for alphanumeric at medium correction; beyond this bwip-js throws. */
const VALUE_MAX_LENGTH = 2000;

export interface QrCodeProps {
  /** The text to encode. */
  value: string;
  /** Width in pixels; the height follows. */
  width?: number;
}

/**
 * A QR code of a value, drawn as an SVG with black modules on a white quiet zone. An empty or
 * oversized value shows an alert and draws nothing.
 */
export function QrCode({ value, width = DEFAULT_WIDTH }: QrCodeProps) {
  const t = useMessages();
  const markup = useMemo(() => {
    if (value.length === 0 || value.length > VALUE_MAX_LENGTH) {
      return null;
    }
    try {
      return toSVG({
        bcid: 'qrcode',
        text: value,
        barcolor: MODULE_COLOUR,
        backgroundcolor: PAPER_COLOUR,
      });
    } catch {
      return null;
    }
  }, [value]);

  if (markup === null) {
    return (
      <InlineAlert
        tone="error"
        title={t('qrcode.error.title')}
        description={t('qrcode.error.unsupported', { value })}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={value}
      style={{ display: 'block', width, lineHeight: 0, background: `#${PAPER_COLOUR}` }}
      // The library draws the modules as SVG shapes; the value itself is never in the markup.
      // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
