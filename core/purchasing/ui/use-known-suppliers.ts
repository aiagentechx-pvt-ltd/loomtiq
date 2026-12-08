import { useState } from 'react';
import type { PagedState, SelectOption } from '@loomtiq/ui/form';

type Supplier = { readonly id: string; readonly code: string; readonly name: string };

/**
 * The read contract has no supplier list, so the supplier filter offers every supplier seen in
 * the pages loaded so far. A filtered page never removes an option.
 */
export function useKnownSuppliers(
  state: PagedState<{ readonly supplier: Supplier }>,
): SelectOption<string>[] {
  const [suppliersById, setSuppliersById] = useState<ReadonlyMap<string, Supplier>>(new Map());
  if (state.kind === 'ready' && state.rows.some((row) => !suppliersById.has(row.supplier.id))) {
    const next = new Map(suppliersById);
    for (const row of state.rows) {
      next.set(row.supplier.id, row.supplier);
    }
    setSuppliersById(next);
  }
  return [...suppliersById.values()]
    .map((supplier) => ({ value: supplier.id, label: `${supplier.code} ${supplier.name}` }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
