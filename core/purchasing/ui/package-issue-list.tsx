import type { PackageIssue } from '@loomtiq/contracts';
import { Button, StatusChip } from '@loomtiq/ui/form';
import { translate, useMessages } from '@loomtiq/ui/shell';
import type { ReceivedPackageRow } from './package-weight-row';
import type { FlagPackageIssue } from './use-flag-package-issue';

/** For example "2 photos"; null without photos. */
export function photoCountText(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? translate('purchasing.packageIssue.photoCount.one')
    : translate('purchasing.packageIssue.photoCount.many', { count });
}

function IssueLine({ issue }: { issue: PackageIssue }) {
  return (
    <div>
      <StatusChip tone="warning" dot>
        {issue.reason.label}
      </StatusChip>{' '}
      {photoCountText(issue.photoFileIds.length)}
    </div>
  );
}

export interface PackageIssueListProps {
  row: ReceivedPackageRow;
  /** False once the receipt is confirmed: its issues are shown and no more are taken. */
  editable: boolean;
  /** The id of the line that says why no package can be flagged; undefined when one can. */
  turnedOffNoteId: string | undefined;
  flagging: FlagPackageIssue;
}

/** The issues flagged on one package, and the action that flags another. */
export function PackageIssueList(props: PackageIssueListProps) {
  const t = useMessages();
  const { row, flagging, turnedOffNoteId } = props;
  const { held, failed, openPackageId } = flagging;
  const isHeldElsewhere = held !== null && held.packageId !== row.packageId;
  const failure = openPackageId === null && failed?.packageId === row.packageId ? failed : null;
  return (
    <>
      {flagging.issuesOf(row.packageId).map((issue) => (
        <IssueLine key={issue.issueId} issue={issue} />
      ))}
      {props.editable ? (
        <Button
          size="small"
          disabled={turnedOffNoteId !== undefined || isHeldElsewhere || flagging.isBusy}
          aria-label={t('purchasing.packageIssue.flagOn', { code: row.packageCode })}
          aria-describedby={turnedOffNoteId}
          onClick={() => flagging.openDialog(row.packageId)}
        >
          {t('purchasing.packageIssue.flag')}
        </Button>
      ) : null}
      {failure ? (
        <p className="lq-field-error" role="alert">
          {failure.message}
        </p>
      ) : null}
    </>
  );
}
