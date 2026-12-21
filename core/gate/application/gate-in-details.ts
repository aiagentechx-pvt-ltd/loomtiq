import type { GateVisitDetails, Quantity } from '@loomtiq/contracts';

interface DetailAuditField {
  field: string;
  after: string | string[];
}

const PASSED = 'passed';
const FAILED = 'failed';

const quantityText = (quantity: Quantity): string => `${quantity.value} ${quantity.unit}`;

/** One audit field for each detail the guard gave: each check as `key: passed|failed`, and the photo ids. A detail left empty is not listed. */
export function detailAuditFields(details: GateVisitDetails): DetailAuditField[] {
  const given: [string, string | null][] = [
    ['driver_phone', details.driverPhone],
    ['container_ref', details.containerRef],
    ['seal_ref', details.sealRef],
    ['invoice_ref', details.invoiceRef],
    ['delivery_note_ref', details.deliveryNoteRef],
    ['gross_weight', details.grossWeight && quantityText(details.grossWeight)],
    [
      'invoice_gross_weight',
      details.invoiceGrossWeight && quantityText(details.invoiceGrossWeight),
    ],
  ];
  const fields: DetailAuditField[] = given.flatMap(([field, after]) =>
    after === null ? [] : [{ field, after }],
  );
  if (details.checks.length > 0) {
    fields.push({
      field: 'checks',
      after: details.checks.map((answer) => `${answer.key}: ${answer.passed ? PASSED : FAILED}`),
    });
  }
  if (details.photoFileIds.length > 0) {
    fields.push({ field: 'photo_file_ids', after: details.photoFileIds });
  }
  return fields;
}
