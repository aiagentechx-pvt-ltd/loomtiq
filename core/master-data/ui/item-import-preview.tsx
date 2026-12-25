import type { ItemImportPreview } from '@loomtiq/contracts';
import { InlineAlert, LoadingState, PlanTableCard, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ItemImportState } from './use-item-import';

/** What the server found in the chosen file. Nothing is saved yet. */
export function ItemImportPreviewView({
  previewState,
  retryPreview,
}: Pick<ItemImportState, 'previewState' | 'retryPreview'>) {
  const t = useMessages();
  switch (previewState.kind) {
    case 'none':
      return null;
    case 'loading':
      return <LoadingState />;
    case 'failed':
      return (
        <InlineAlert
          tone="error"
          title={t('item.import.previewFailed')}
          action={{ label: t('list.error.retry'), onClick: retryPreview, button: true }}
        />
      );
    case 'refused':
      return <InlineAlert tone="error" title={previewState.reason} />;
    case 'read':
      return <PreviewResult preview={previewState.preview} />;
  }
}

function PreviewResult({ preview }: { preview: ItemImportPreview }) {
  const t = useMessages();
  const { rows, readyCount, refusedCount } = preview;
  if (rows.length === 0) {
    return <InlineAlert tone="error" title={t('item.import.noRows')} />;
  }
  return (
    <>
      {refusedCount > 0 ? (
        <InlineAlert
          tone="error"
          title={t('item.import.refused', { refused: refusedCount, total: rows.length })}
        />
      ) : (
        <InlineAlert tone="success" title={t('item.import.ready', { count: readyCount })} />
      )}
      <RowTable rows={rows} />
    </>
  );
}

type PreviewRow = ItemImportPreview['rows'][number];

function RowTable({ rows }: { rows: readonly PreviewRow[] }) {
  const t = useMessages();
  // Refused rows first, so that nobody has to look for them among the others.
  const refused = rows.filter(({ outcome }) => outcome === 'refused');
  const ready = rows.filter(({ outcome }) => outcome === 'ready');
  return (
    <PlanTableCard label={t('item.import.preview')}>
      <table className="lq-plan-table" aria-label={t('item.import.preview')}>
        <thead>
          <tr>
            <th scope="col" className="lq-qty">
              {t('item.import.col.row')}
            </th>
            <th scope="col">{t('item.col.code')}</th>
            <th scope="col">{t('item.col.name')}</th>
            <th scope="col">{t('item.import.col.result')}</th>
          </tr>
        </thead>
        <tbody>
          {[...refused, ...ready].map((row) => (
            <tr key={row.rowNumber}>
              <td className="lq-qty">{row.rowNumber}</td>
              <td>{textOrDash(row.code)}</td>
              <td>{textOrDash(row.name)}</td>
              <td>
                <RowResult row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}

function RowResult({ row: { rowNumber, outcome, refusals } }: { row: PreviewRow }) {
  const t = useMessages();
  if (outcome === 'ready') {
    return <StatusChip tone="success">{t('item.import.rowOk')}</StatusChip>;
  }
  return refusals.map(({ field, message }) => (
    <div key={`${field ?? ''}: ${message}`} className="lq-field-error">
      {field === null
        ? t('item.import.wholeRowRefused', { row: rowNumber, reason: message })
        : t('item.import.rowRefused', { row: rowNumber, column: field, reason: message })}
    </div>
  ));
}
