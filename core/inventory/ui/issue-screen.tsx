import {
  Button,
  EmptyState,
  ErrorState,
  FactList,
  formatPlainDate,
  HeldCommandNotice,
  InlineAlert,
  LoadingState,
  PlanTableCard,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { IssueTable } from './issue-table';
import type { MaterialRequestApi } from './material-request-api';
import { MaterialRequestHistory } from './material-request-history';
import { useIssueLines, useIssueSource, type IssueSource } from './use-issue-request';

export interface IssueScreenProps {
  api: MaterialRequestApi;
  materialRequestId: string;
  /** The user holds `inventory.issue-production.save`. */
  canIssue: boolean;
  /** The allocation board; the host owns routes. */
  boardHref: string;
  /** The stock explorer. */
  stockHref: string;
}

function IssueSuccess({ boardHref, stockHref }: Pick<IssueScreenProps, 'boardHref' | 'stockHref'>) {
  const t = useMessages();
  return (
    <>
      <InlineAlert tone="success" title={t('inventory.issue.done')} />
      <a className="lq-code-link" href={boardHref}>
        {t('inventory.issue.toBoard')}
      </a>{' '}
      <a className="lq-code-link" href={stockHref}>
        {t('inventory.issue.toStock')}
      </a>
    </>
  );
}

function IssueFacts({ request }: { request: IssueSource['request'] }) {
  const t = useMessages();
  return (
    <FactList
      entries={[
        { key: 'number', label: t('inventory.issue.header.request'), value: request.number },
        { key: 'for', label: t('inventory.issue.header.for'), value: request.forDocument?.code },
        {
          key: 'neededBy',
          label: t('inventory.issue.header.neededBy'),
          value: formatPlainDate(request.neededBy),
        },
        {
          key: 'toLocation',
          label: t('inventory.issue.header.toLocation'),
          value: request.toLocation.code,
        },
      ]}
    />
  );
}

function IssueLines(props: IssueScreenProps & { source: IssueSource }) {
  const t = useMessages();
  const { api, source, canIssue } = props;
  const issue = useIssueLines(api, source);
  const { request } = source;

  if (issue.isIssued) {
    return <IssueSuccess boardHref={props.boardHref} stockHref={props.stockHref} />;
  }
  return (
    <>
      <IssueFacts request={request} />
      <MaterialRequestHistory api={api} materialRequestId={request.materialRequestId} />
      <HeldCommandNotice
        offer={issue.offer}
        isBusy={issue.isBusy}
        onSendAgain={() => void issue.confirm()}
        onDrop={issue.drop}
      />
      {issue.failure === null ? null : <InlineAlert tone="error" title={issue.failure} />}
      <PlanTableCard
        label={t('inventory.issue.table')}
        toolbar={
          canIssue ? (
            <Button
              primary
              disabled={!issue.canConfirm}
              busy={issue.isBusy}
              onClick={() => void issue.confirm()}
            >
              {t('inventory.issue.confirm')}
            </Button>
          ) : null
        }
      >
        {source.held.length === 0 ? (
          <EmptyState kind="nothing-yet" titleKey="inventory.issue.empty" />
        ) : (
          <IssueTable
            rows={source.held}
            picked={canIssue ? issue.picked : null}
            quantityOf={issue.quantityOf}
            problemOf={issue.problemOf}
            refusedLine={issue.refusedLine}
            isLocked={issue.isLocked}
            onToggle={issue.toggle}
            onQuantity={issue.setQuantity}
          />
        )}
      </PlanTableCard>
    </>
  );
}

/** The stock held for one request, and the issue of it to the production place. */
export function IssueScreen(props: IssueScreenProps) {
  const state = useIssueSource(props.api, props.materialRequestId);
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed' || state.value === null) {
    return <ErrorState titleKey="inventory.issue.error.load" />;
  }
  return <IssueLines {...props} source={state.value} />;
}
