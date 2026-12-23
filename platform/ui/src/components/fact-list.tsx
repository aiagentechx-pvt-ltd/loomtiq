import { theme } from 'antd';
import type { CSSProperties, ReactElement } from 'react';
import { useMessages } from '../provider/use-ui';

const FACT_MIN_WIDTH = 140;
const LABEL_LETTER_SPACING = '0.04em';

export interface FactListEntry {
  key: string;
  /** Translated text: packs supply some labels as data. */
  label: string;
  /** Text or an element the caller formats; never a number or boolean. */
  value: string | ReactElement | null | undefined;
  /** Spans from the first column to the last. */
  wide?: boolean;
}

type FactListItem = FactListEntry | false | null | undefined;

function isFactListEntry(entry: FactListItem): entry is FactListEntry {
  return entry !== false && entry != null;
}

function isBlankText(value: string): boolean {
  return value.trim() === '';
}

/**
 * A record's facts as a definition list: a small label in capitals above a bold value, columns
 * that fit at 140px.
 * A missing or blank value reads "Not set".
 */
export function FactList({ entries }: { entries: readonly FactListItem[] }) {
  const message = useMessages();
  const { token } = theme.useToken();
  const listStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fit, minmax(${FACT_MIN_WIDTH}px, 1fr))`,
    gap: token.marginSM,
    margin: 0,
  };
  const labelStyle: CSSProperties = {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
    fontWeight: 'var(--lq-font-weight-heading)',
    letterSpacing: LABEL_LETTER_SPACING,
    textTransform: 'uppercase',
  };
  const valueStyle: CSSProperties = {
    margin: 0,
    color: token.colorText,
    fontSize: token.fontSize,
    fontWeight: 'var(--lq-font-weight-emphasis)',
    fontVariantNumeric: 'tabular-nums',
  };
  const notSetStyle: CSSProperties = {
    ...valueStyle,
    color: token.colorTextSecondary,
    fontWeight: 'normal',
  };

  return (
    <dl style={listStyle}>
      {entries.filter(isFactListEntry).map((entry) => {
        const missing =
          entry.value == null || (typeof entry.value === 'string' && isBlankText(entry.value));
        return (
          <div key={entry.key} style={entry.wide ? { gridColumn: '1 / -1' } : undefined}>
            <dt style={labelStyle}>{entry.label}</dt>
            <dd style={missing ? notSetStyle : valueStyle}>
              {missing ? message('form.notSet') : entry.value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
