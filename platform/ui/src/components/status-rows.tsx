import type { ReactNode } from 'react';

export interface StatusRowsRow {
  key: string;
  label: string;
  detail?: string;
  chip: ReactNode;
}

/** Rows of a label and an optional detail line with a status chip on the right. */
export function StatusRows({ rows }: { rows: readonly StatusRowsRow[] }) {
  return (
    <ul className="lq-status-rows" role="list">
      {rows.map((row) => (
        <li key={row.key} className="lq-status-rows-item">
          <span className="lq-status-rows-text">
            <span className="lq-status-rows-label">{row.label}</span>
            {row.detail ? <span className="lq-status-rows-detail">{row.detail}</span> : null}
          </span>
          <span className="lq-status-rows-chip">{row.chip}</span>
        </li>
      ))}
    </ul>
  );
}
