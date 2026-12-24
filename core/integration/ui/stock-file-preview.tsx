import {
  stockSnapshotHeaders,
  type StockSnapshotIssue,
  type StockSnapshotPreview,
} from '@loomtiq/contracts';
import { InlineAlert, LoadingState, PlanTableCard, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { countText } from './integration-words';
import type { StockFileUploadState } from './use-stock-file-upload';

const columnHeadings: Readonly<Record<string, string>> = stockSnapshotHeaders;

/** The heading in the file, as the person sees it there. */
function useFieldText() {
  const t = useMessages();
  return (field: string | null): string => {
    if (field === null) {
      return t('integration.stockFile.wholeFile');
    }
    return field === 'takenAt' ? t('integration.stockFile.time') : (columnHeadings[field] ?? field);
  };
}

function IssuesTable({ issues }: { issues: readonly StockSnapshotIssue[] }) {
  const t = useMessages();
  const fieldText = useFieldText();
  return (
    <PlanTableCard label={t('integration.stockFile.issues')}>
      <table className="lq-plan-table" aria-label={t('integration.stockFile.issues')}>
        <thead>
          <tr>
            <th scope="col">{t('integration.stockFile.column.row')}</th>
            <th scope="col">{t('integration.stockFile.column.field')}</th>
            <th scope="col">{t('integration.stockFile.column.value')}</th>
            <th scope="col">{t('integration.stockFile.column.problem')}</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((issue) => (
            <tr key={`${issue.rowNumber}:${issue.field ?? ''}:${issue.message}`}>
              <td>{issue.rowNumber}</td>
              <td>{fieldText(issue.field)}</td>
              <td>{textOrDash(issue.value)}</td>
              <td>{issue.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}

function PreviewResult({ preview }: { preview: StockSnapshotPreview }) {
  const t = useMessages();
  const { rowCount, issueCount, issues } = preview;
  if (issueCount > 0) {
    return (
      <>
        <InlineAlert
          tone="error"
          title={t('integration.stockFile.problems', {
            count: countText(issueCount),
            shown: countText(issues.length),
          })}
        />
        <IssuesTable issues={issues} />
      </>
    );
  }
  return rowCount === 0 ? (
    <InlineAlert tone="error" title={t('integration.stockFile.noRows')} />
  ) : (
    <InlineAlert
      tone="success"
      title={t('integration.stockFile.clean', { count: countText(rowCount) })}
    />
  );
}

/** What the server found in the file. Nothing is stored yet. */
export function StockFilePreview({
  upload: { previewState, retryPreview },
}: {
  upload: StockFileUploadState;
}) {
  const t = useMessages();
  switch (previewState.kind) {
    case 'incomplete':
      return null;
    case 'loading':
      return <LoadingState />;
    case 'failed':
      return (
        <InlineAlert
          tone="error"
          title={t('integration.stockFile.previewFailed')}
          action={{ label: t('list.error.retry'), onClick: retryPreview, button: true }}
        />
      );
    case 'refused':
      return <InlineAlert tone="error" title={previewState.reason} />;
    case 'read':
      return <PreviewResult preview={previewState.preview} />;
  }
}
