import { packageLabelsSchema, type PackageLabels } from '@loomtiq/contracts';
import { expectedReceiptParts } from './expected-receipt-parts';
import { named, quantityOf, readInScope, type PurchasingReadCaller } from './read-support';

type DeclaredPackage = Awaited<
  ReturnType<typeof expectedReceiptParts>
>['declared']['packages'][number];

/** Packages grouped by line, each list in insert order. */
function packagesByLineId(packages: readonly DeclaredPackage[]) {
  const byLine = new Map<string, DeclaredPackage[]>();
  for (const stored of [...packages].sort((left, right) => left.id.localeCompare(right.id))) {
    const known = byLine.get(stored.expectedReceiptLineId) ?? [];
    known.push(stored);
    byLine.set(stored.expectedReceiptLineId, known);
  }
  return byLine;
}

/** The declared packages of one expected receipt, numbered 1..total in line then insert order. */
export async function readPackageLabels(
  caller: PurchasingReadCaller,
  id: string,
): Promise<PackageLabels> {
  return readInScope(caller, async (tx) => {
    const { receipt, lines, heads, declared } = await expectedReceiptParts(tx, id);
    const grouped = packagesByLineId(declared.packages);
    const items = await caller.ports.lookupItems(
      tx,
      heads.map((head) => head.itemId),
    );
    const suppliers = await caller.ports.lookupSuppliers(tx, [receipt.supplierId]);
    const labels = [];
    for (const line of lines) {
      const head = heads.find((entry) => entry.id === line.purchaseOrderLineId);
      if (!head) {
        throw new Error(`Order line ${line.purchaseOrderLineId} was not visible.`);
      }
      for (const stored of grouped.get(line.id) ?? []) {
        labels.push({
          id: stored.id,
          packageCode: stored.packageCode,
          label: stored.label,
          lotCode: stored.lotCode,
          item: named(items, head.itemId),
          quantity: quantityOf(stored.quantityValue, stored.quantityUnit),
        });
      }
    }
    const total = labels.length;
    return packageLabelsSchema.parse({
      expectedReceiptNumber: receipt.number,
      supplier: named(suppliers, receipt.supplierId),
      labels: labels.map((entry, index) => ({
        ...entry,
        number: index + 1,
        total,
      })),
    });
  });
}
