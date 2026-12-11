import type { PackingListPreview, PackingListRow } from '@loomtiq/contracts';
import { quantityText, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { en, useMessages, type MessageKey } from '@loomtiq/ui/shell';

/** Catalogue text when present; otherwise the preview's own message (which names the value). */
function importIssueReason(code: string, message: string, t: (key: MessageKey) => string): string {
  const key = `purchasing.error.${code}`;
  if (!Object.hasOwn(en, key)) {
    return message;
  }
  const catalogue = t(key as MessageKey);
  return message.startsWith(catalogue) ? message : catalogue;
}

/** Shared issue list for packing-list and order-import preview rows. */
export function ImportIssueList({
  issues,
}: {
  issues: readonly PackingListRow['issues'][number][];
}) {
  const t = useMessages();
  if (issues.length === 0) {
    return textOrDash(null);
  }
  return (
    <ul>
      {issues.map((issue) => (
        <li key={`${issue.code}-${issue.field ?? ''}-${issue.value ?? ''}`}>
          {importIssueReason(issue.code, issue.message, t)}
        </li>
      ))}
    </ul>
  );
}

function RowIssues({ row }: { row: PackingListRow }) {
  return <ImportIssueList issues={row.issues} />;
}

function PreviewRows({ rows }: { rows: readonly PackingListRow[] }) {
  const t = useMessages();
  return (
    <table aria-label={t('purchasing.packingListUpload.rows')}>
      <thead>
        <tr>
          <th scope="col">{t('purchasing.packingListUpload.column.row')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.package')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.quantity')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.outcome')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.reason')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.rowNumber}>
            <td>{row.rowNumber}</td>
            <td>{textOrDash(row.packageNumber)}</td>
            <td className="lq-qty">{quantityText(row.quantity)}</td>
            <td>
              <StatusChip tone={row.outcome === 'ready' ? 'success' : 'error'}>
                {t(`purchasing.packingListUpload.outcome.${row.outcome}`)}
              </StatusChip>
            </td>
            <td>
              <RowIssues row={row} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PreviewLines({ lines }: { lines: PackingListPreview['lines'] }) {
  const t = useMessages();
  if (lines.length === 0) {
    return null;
  }
  return (
    <table aria-label={t('purchasing.packingListUpload.lines')}>
      <thead>
        <tr>
          <th scope="col">{t('purchasing.packingListUpload.column.order')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.line')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.lineSum')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.open')}</th>
          <th scope="col">{t('purchasing.packingListUpload.column.declared')}</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.purchaseOrderLineId}>
            <td>{line.purchaseOrderNumber}</td>
            <td>{line.lineNumber}</td>
            <td className="lq-qty">{quantityText(line.quantity)}</td>
            <td className="lq-qty">{quantityText(line.openQuantity)}</td>
            <td className="lq-qty">{quantityText(line.alreadyDeclared)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface PackingListPreviewTableProps {
  preview: PackingListPreview;
}

/** Package rows and line sums from a packing-list preview; quantities stay exact. */
export function PackingListPreviewTable({ preview }: PackingListPreviewTableProps) {
  return (
    <>
      <PreviewRows rows={preview.rows} />
      <PreviewLines lines={preview.lines} />
    </>
  );
}
