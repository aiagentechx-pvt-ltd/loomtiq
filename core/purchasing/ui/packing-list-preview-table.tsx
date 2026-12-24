import type { PackingListPreview, PackingListRow } from '@loomtiq/contracts';
import { PlanTableCard, quantityText, Stack, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MissingValuesNotice } from './missing-values-notice';
import { purchasingErrorText } from './purchasing-error-messages';
import { UnusedHeadingsNotice } from './unused-headings-notice';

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
    <ul className="lq-plain-list">
      {issues.map((issue) => (
        <li key={`${issue.code}-${issue.field ?? ''}-${issue.value ?? ''}`}>
          {purchasingErrorText(issue, t)}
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
    <PlanTableCard label={t('purchasing.packingListUpload.rows')}>
      <table className="lq-plan-table" aria-label={t('purchasing.packingListUpload.rows')}>
        <thead>
          <tr>
            <th scope="col" className="lq-qty">
              {t('purchasing.packingListUpload.column.row')}
            </th>
            <th scope="col">{t('purchasing.packingListUpload.column.package')}</th>
            <th scope="col" className="lq-qty">
              {t('purchasing.packingListUpload.column.quantity')}
            </th>
            <th scope="col">{t('purchasing.packingListUpload.column.outcome')}</th>
            <th scope="col">{t('purchasing.packingListUpload.column.reason')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rowNumber}>
              <td className="lq-qty">{row.rowNumber}</td>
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
    </PlanTableCard>
  );
}

function PreviewLines({ lines }: { lines: PackingListPreview['lines'] }) {
  const t = useMessages();
  if (lines.length === 0) {
    return null;
  }
  return (
    <PlanTableCard label={t('purchasing.packingListUpload.lines')}>
      <table className="lq-plan-table" aria-label={t('purchasing.packingListUpload.lines')}>
        <thead>
          <tr>
            <th scope="col">{t('purchasing.packingListUpload.column.order')}</th>
            <th scope="col" className="lq-qty">
              {t('purchasing.packingListUpload.column.line')}
            </th>
            <th scope="col" className="lq-qty">
              {t('purchasing.packingListUpload.column.lineSum')}
            </th>
            <th scope="col" className="lq-qty">
              {t('purchasing.packingListUpload.column.open')}
            </th>
            <th scope="col" className="lq-qty">
              {t('purchasing.packingListUpload.column.declared')}
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.purchaseOrderLineId}>
              <td>{line.purchaseOrderNumber}</td>
              <td className="lq-qty">{line.lineNumber}</td>
              <td className="lq-qty">{quantityText(line.quantity)}</td>
              <td className="lq-qty">{quantityText(line.openQuantity)}</td>
              <td className="lq-qty">{quantityText(line.alreadyDeclared)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}

export interface PackingListPreviewTableProps {
  preview: PackingListPreview;
}

/** Package rows and line sums from a packing-list preview; quantities stay exact. */
export function PackingListPreviewTable({ preview }: PackingListPreviewTableProps) {
  return (
    <Stack>
      <UnusedHeadingsNotice unusedHeadings={preview.unusedHeadings} />
      <MissingValuesNotice missingValues={preview.missingValues} />
      <PreviewRows rows={preview.rows} />
      <PreviewLines lines={preview.lines} />
    </Stack>
  );
}
