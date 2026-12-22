import type { PackageLabels } from '@loomtiq/contracts';
import { receivingSampleIds } from './purchasing-receiving-sample';

const sampleItem = {
  id: receivingSampleIds.item,
  code: 'ITEM-001',
  name: 'Sample item',
};

const sampleSupplier = {
  id: receivingSampleIds.supplier,
  code: 'SUP-001',
  name: 'First Supplier',
};

/** Three package labels for screen and memory-API tests (AC1). */
export function samplePackageLabels(
  expectedReceiptNumber: string | null = 'ER-0001',
): PackageLabels {
  const total = 3;
  return {
    expectedReceiptNumber,
    supplier: sampleSupplier,
    labels: [1, 2, 3].map((number) => ({
      id: `0199b2a0-7c31-7abc-8def-0b${String(number).padStart(10, '0')}`,
      packageCode: `PKG-${String(number).padStart(4, '0')}`,
      label: `P-${String(number).padStart(2, '0')}`,
      number,
      total,
      lotCode: number === 2 ? null : `LOT-${number}`,
      item: sampleItem,
      quantity: { value: `${String(100 * number)}.000`, unit: 'PCS' },
    })),
  };
}
