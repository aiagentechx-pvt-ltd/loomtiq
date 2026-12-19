import type { GateVisitDetails, Quantity } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';

interface DetailAuditField {
  field: string;
  after: string;
}

const quantityText = (quantity: Quantity): string => `${quantity.value} ${quantity.unit}`;

const NOT_STORED_YET = 'Checks and photos are not stored yet (#724).';

/** Checks and photos have no table until #724, so they are refused instead of dropped. */
export function assertDetailsStorable(details: GateVisitDetails): void {
  const notStored = [
    { field: 'details.checks', given: details.checks.length > 0 },
    { field: 'details.photoFileIds', given: details.photoFileIds.length > 0 },
  ].filter((entry) => entry.given);
  if (notStored.length > 0) {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: notStored.map((entry) => ({ field: entry.field, message: NOT_STORED_YET })),
    });
  }
}

/** One audit field for each detail the guard gave. A detail left empty is not listed. */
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
  return given.flatMap(([field, after]) => (after === null ? [] : [{ field, after }]));
}
