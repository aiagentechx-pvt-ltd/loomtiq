import type { CustomHeaderProps } from 'ag-grid-react';

/** A header for a narrow column: a screen reader hears the column's `headerName`, and nothing is drawn. */
export function HiddenHeader({ displayName }: Pick<CustomHeaderProps, 'displayName'>) {
  return <span className="lq-sr-only">{displayName}</span>;
}
