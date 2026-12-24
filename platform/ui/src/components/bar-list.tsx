import { parseDecimal } from '@loomtiq/decimal';
import { useMessages } from '../provider/use-ui';

const FULL_BAR = 100;

export interface BarListRow {
  label: string;
  /** Already formatted by the caller. */
  value: string;
  /** The bar's length as a decimal string from 0 to 100, also written as the row's share. */
  percent: string;
  /** Neutral grey instead of the primary colour. */
  tone?: 'neutral';
}

function barWidth(row: BarListRow): number {
  const width = parseDecimal(row.percent).toNumber();
  if (width < 0 || width > FULL_BAR) {
    throw new Error(
      `BarList percent for "${row.label}" is ${row.percent}, which is outside 0 to 100`,
    );
  }
  return width;
}

export interface BarListProps {
  rows: readonly BarListRow[];
  /** `hidden` when the bars are only compared with each other, such as each with the longest. */
  shares?: 'shown' | 'hidden';
}

/** Rows of a label, a bar, a value and a share. The bar repeats what the text says. */
export function BarList({ rows, shares = 'shown' }: BarListProps) {
  const t = useMessages();
  return (
    <ul className="lq-bar-list" role="list" data-shares={shares}>
      {rows.map((row, index) => (
        <li key={`${row.label}-${index}`} className="lq-bar-row">
          <span className="lq-bar-label">{row.label}</span>
          <span className="lq-bar-track" aria-hidden="true">
            <i data-tone={row.tone} style={{ width: `${barWidth(row)}%` }} />
          </span>
          <span className="lq-bar-value">{row.value}</span>
          {shares === 'shown' ? (
            <span className="lq-bar-share">
              {t('form.barList.share', { percent: row.percent })}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
