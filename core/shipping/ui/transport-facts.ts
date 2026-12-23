import type { DispatchSheet } from '@loomtiq/contracts';
import { textOrDash, type FactListEntry } from '@loomtiq/ui/form';
import type { useMessages } from '@loomtiq/ui/shell';

/** Where a dispatch goes and in what: the facts its note prints and the guard compares. */
export function transportFacts(
  sheet: DispatchSheet,
  t: ReturnType<typeof useMessages>,
): FactListEntry[] {
  return [
    {
      key: 'destination',
      label: t('shipping.form.destination'),
      value: textOrDash(sheet.destination),
    },
    { key: 'vehicle', label: t('shipping.form.vehicle'), value: sheet.vehicleRef },
    { key: 'driver', label: t('shipping.form.driver'), value: sheet.driverName },
    { key: 'seal', label: t('shipping.form.seal'), value: textOrDash(sheet.sealRef) },
    {
      key: 'deliveryNote',
      label: t('shipping.form.deliveryNote'),
      value: textOrDash(sheet.deliveryNoteRef),
    },
  ];
}
