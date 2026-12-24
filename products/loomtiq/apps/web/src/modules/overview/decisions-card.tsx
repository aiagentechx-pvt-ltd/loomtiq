import { useCallback } from 'react';
import { Button, EmptyState, InlineAlert, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { runsAddress } from '../integration/connector-addresses';
import { decisionRows } from './executive-export-rows';
import { executivePaths } from './executive-paths';
import { LoadedCard } from './loaded-card';
import type { Translate } from './measure-tile';
import {
  decisionTexts,
  type DecisionKind,
  type DecisionRights,
  type DecisionText,
} from './open-decisions';
import { readOpenDecisions, type DecisionApis, type OpenDecisions } from './read-open-decisions';

const NAME_SEPARATOR = ', ';

/** The full list behind each kind of decision. */
const lists = {
  lot: { nameKey: 'overview.executive.decisions.list.lots', address: executivePaths.worklist },
  receipt: {
    nameKey: 'overview.executive.decisions.list.receipts',
    address: executivePaths.inbound,
  },
  count: {
    nameKey: 'overview.executive.decisions.list.counts',
    address: executivePaths.stockCounts,
  },
  posting: { nameKey: 'overview.executive.decisions.list.postings', address: runsAddress() },
} as const satisfies Record<DecisionKind, { nameKey: MessageKey; address: string }>;

type OpenPath = (path: string) => void;

function DecisionRow({ row, onOpenPath }: { row: DecisionText; onOpenPath: OpenPath }) {
  const { name, why, tone, age, address } = row;
  return (
    <tr>
      <td>
        {address === null ? (
          name
        ) : (
          <Button
            kind="link"
            size="small"
            onClick={() => {
              onOpenPath(address);
            }}
          >
            {name}
          </Button>
        )}
      </td>
      <td>
        <StatusChip tone={tone}>{why}</StatusChip>
      </td>
      <td className="lq-qty">{textOrDash(age)}</td>
    </tr>
  );
}

function DecisionTable({
  rows,
  onOpenPath,
}: {
  rows: readonly DecisionText[];
  onOpenPath: OpenPath;
}) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('overview.executive.decisions.title')}>
      <thead>
        <tr>
          <th scope="col">{t('overview.executive.decisions.item')}</th>
          <th scope="col">{t('overview.executive.decisions.why')}</th>
          <th scope="col" className="lq-qty">
            {t('overview.executive.decisions.age')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <DecisionRow key={row.key} row={row} onOpenPath={onOpenPath} />
        ))}
      </tbody>
    </table>
  );
}

interface DecisionsProps {
  decisions: OpenDecisions;
  rights: DecisionRights;
  onRetry: () => void;
  onOpenPath: OpenPath;
}

function Decisions({ decisions, rights, onRetry, onOpenPath }: DecisionsProps) {
  const t = useMessages();
  const { failed, hasMore } = decisions;
  const rows = decisionTexts(t, decisions, rights);
  const failedNames = failed.map((kind) => t(lists[kind].nameKey)).join(NAME_SEPARATOR);
  return (
    <>
      {failed.length > 0 ? (
        <InlineAlert
          tone="warning"
          title={t('overview.executive.decisions.notLoaded', { lists: failedNames })}
          action={{ label: t('list.error.retry'), onClick: onRetry }}
        />
      ) : null}
      {rows.length > 0 ? <DecisionTable rows={rows} onOpenPath={onOpenPath} /> : null}
      {rows.length === 0 && failed.length === 0 && !hasMore ? (
        <EmptyState kind="nothing-yet" titleKey="overview.executive.decisions.empty" compact />
      ) : null}
      {hasMore ? (
        <p className="lq-section-note">{t('overview.executive.decisions.hasMore')}</p>
      ) : null}
    </>
  );
}

function exportRowsOf(t: Translate, decisions: OpenDecisions, rights: DecisionRights) {
  return decisionRows(t, {
    decisions: decisionTexts(t, decisions, rights),
    failedLists: decisions.failed.map((kind) => t(lists[kind].nameKey)),
  });
}

export interface DecisionsCardProps extends DecisionApis {
  rights: DecisionRights;
  onOpenPath: OpenPath;
}

/** What waits for a person, the longest wait first, from every list the person may see. */
export function DecisionsCard({
  lotApi,
  receiptApi,
  countApi,
  postingApi,
  rights,
  onOpenPath,
}: DecisionsCardProps) {
  const t = useMessages();
  const load = useCallback(
    () => readOpenDecisions({ lotApi, receiptApi, countApi, postingApi }),
    [lotApi, receiptApi, countApi, postingApi],
  );
  const isOfAllBranches = [receiptApi, countApi, postingApi].some((api) => api !== undefined);
  const shownLists = [
    lotApi && lists.lot,
    receiptApi && lists.receipt,
    countApi && lists.count,
    postingApi && lists.posting,
  ].filter((list) => list !== undefined);
  return (
    <LoadedCard<OpenDecisions>
      part="decisions"
      titleKey="overview.executive.decisions.title"
      headerEnd={t('overview.executive.decisions.oldestFirst')}
      load={load}
      rowsOf={(decisions) => exportRowsOf(t, decisions, rights)}
      errorKey="overview.executive.decisions.error"
    >
      {(decisions, retry) => (
        <>
          <Decisions
            decisions={decisions}
            rights={rights}
            onRetry={retry}
            onOpenPath={onOpenPath}
          />
          {isOfAllBranches ? (
            <p className="lq-section-note">{t('overview.executive.decisions.scope')}</p>
          ) : null}
          <nav aria-label={t('overview.executive.decisions.lists')}>
            {shownLists.map(({ nameKey, address }) => (
              <Button
                key={nameKey}
                kind="link"
                size="small"
                onClick={() => {
                  onOpenPath(address);
                }}
              >
                {t(nameKey)}
              </Button>
            ))}
          </nav>
        </>
      )}
    </LoadedCard>
  );
}
