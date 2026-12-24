import type { PackingListPreview, PurchaseOrderImportPreview } from '@loomtiq/contracts';
import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

type MissingValue = (PackingListPreview | PurchaseOrderImportPreview)['missingValues'][number];

/** Keeps the notice to one line for a file with thousands of rows. */
const listedRowsMax = 10;

const titleKeys = {
  unitPrice: 'purchasing.importMissing.unitPrice',
  currency: 'purchasing.importMissing.currency',
  expectedDate: 'purchasing.importMissing.expectedDate',
  netWeight: 'purchasing.importMissing.netWeight',
  grossWeight: 'purchasing.importMissing.grossWeight',
} as const satisfies Record<MissingValue['field'], MessageKey>;

/** One warning for each optional value the import would leave empty, with the rows to look at. */
export function MissingValuesNotice({ missingValues }: { missingValues: readonly MissingValue[] }) {
  const t = useMessages();
  return missingValues.map(({ field, rowNumbers }) => {
    const listedRowNumbers = rowNumbers.slice(0, listedRowsMax).join(', ');
    const unlistedCount = rowNumbers.length - listedRowsMax;
    return (
      <InlineAlert
        key={field}
        tone="warning"
        title={t(titleKeys[field], { count: rowNumbers.length })}
        description={
          unlistedCount > 0
            ? t('purchasing.importMissing.rowsAndMore', {
                rows: listedRowNumbers,
                more: unlistedCount,
              })
            : t('purchasing.importMissing.rows', { rows: listedRowNumbers })
        }
      />
    );
  });
}
