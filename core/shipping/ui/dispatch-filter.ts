import type { DispatchList } from '@loomtiq/contracts';

export type DispatchRow = DispatchList['rows'][number];

/** A row matches when every word typed is part of its number, customer, reference or vehicle. */
export function matchesSearch(row: DispatchRow, text: string): boolean {
  const haystack = [row.number, row.customerName, row.customerReference, row.vehicleRef]
    .join(' ')
    .toLowerCase();
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '')
    .every((word) => haystack.includes(word));
}
