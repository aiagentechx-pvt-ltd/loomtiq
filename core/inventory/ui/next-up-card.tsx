import { useId, useState, type ReactNode } from 'react';
import {
  Button,
  ChipTabs,
  EmptyState,
  formatPlainDate,
  LoadingState,
  PlanTableCard,
  SectionCard,
  textOrDash,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { countTasks, issueTasks, putAwayTasks, type NextUpKind, type NextUpTask } from './next-up';
import { contentsLine } from './put-away-queue-table';
import type { HomeRead, HomeWork } from './use-home-work';

const TASKS_SHOWN = 10;
const PLACES_SEPARATOR = ', ';
/** The order of the list: requests first, then put-away, then counts. */
const KINDS = ['issue', 'put_away', 'count'] as const satisfies readonly NextUpKind[];

interface NextUpActions {
  /** Called by Start pick with the request; without it the button is off and the reason stands under the list. */
  onStartPick?: (materialRequestId: string) => void;
  /** Called by Open on put-away work; without it the row has a dash. */
  onOpenPutAway?: () => void;
  /** Called by Open on a count with its id; without it the row has a dash. */
  onOpenCount?: (stockCountId: string) => void;
}

export interface NextUpCardProps extends NextUpActions {
  /** The reads, made once by the home, which its tiles share. */
  work: Pick<HomeWork, 'requestLines' | 'putAway' | 'openCounts'>;
}

/** The cells of one row that differ by kind; the kind and the assigned cell are the same for all. */
interface TaskCells {
  key: string;
  due: string;
  subject: string;
  from: string;
  quantity: string;
  /** Null draws a dash. */
  action: ReactNode;
}

interface CellWords {
  t: ReturnType<typeof useMessages>;
  formatDateTime: ReturnType<typeof useBranchClock>['formatDateTime'];
}

type TaskOf<Kind extends NextUpKind> = Extract<NextUpTask, { kind: Kind }>;

function issueCells(
  task: TaskOf<'issue'>,
  { t }: CellWords,
  {
    onStartPick,
    startPickReasonId,
  }: Pick<NextUpActions, 'onStartPick'> & { startPickReasonId: string },
): TaskCells {
  const { materialRequestId, number, forDocument } = task;
  return {
    key: materialRequestId,
    due: formatPlainDate(task.neededBy),
    subject: forDocument === null ? number : `${number} · ${forDocument.code}`,
    // A request can hold stock at several places; its issue page lists them.
    from: textOrDash(null),
    quantity: t('inventory.home.nextUp.requestLines', { count: task.lineCount }),
    action: task.canPick ? (
      <Button
        size="small"
        disabled={onStartPick === undefined}
        aria-label={t('inventory.home.nextUp.startPickOf', { number })}
        aria-describedby={onStartPick === undefined ? startPickReasonId : undefined}
        onClick={() => onStartPick?.(materialRequestId)}
      >
        {t('inventory.home.nextUp.startPick')}
      </Button>
    ) : null,
  };
}

function putAwayCells(
  { row }: TaskOf<'put_away'>,
  { t, formatDateTime }: CellWords,
  onOpenPutAway: NextUpActions['onOpenPutAway'],
): TaskCells {
  const subject =
    row.kind === 'handling_unit' ? row.handlingUnit.code : textOrDash(row.contents[0]?.item.code);
  return {
    key: row.rowKey,
    due: t('inventory.home.nextUp.since', { when: formatDateTime(row.lastMovementAt) }),
    subject,
    from: row.location.code,
    quantity: contentsLine(row, t),
    action: onOpenPutAway ? (
      <Button
        size="small"
        aria-label={t('inventory.home.nextUp.openPutAwayOf', { name: subject })}
        onClick={onOpenPutAway}
      >
        {t('inventory.home.nextUp.open')}
      </Button>
    ) : null,
  };
}

function countCells(
  { count }: TaskOf<'count'>,
  { t, formatDateTime }: CellWords,
  onOpenCount: NextUpActions['onOpenCount'],
): TaskCells {
  return {
    key: count.stockCountId,
    due: t('inventory.home.nextUp.since', { when: formatDateTime(count.frozenAt) }),
    subject: count.number,
    from: count.places.map(({ code }) => code).join(PLACES_SEPARATOR),
    quantity: t('inventory.home.nextUp.countLines', {
      counted: count.countedLineCount,
      total: count.lineCount,
    }),
    action: onOpenCount ? (
      <Button
        size="small"
        aria-label={t('inventory.home.nextUp.openCountOf', { number: count.number })}
        onClick={() => onOpenCount(count.stockCountId)}
      >
        {t('inventory.home.nextUp.open')}
      </Button>
    ) : null,
  };
}

function cellsOf(
  task: NextUpTask,
  words: CellWords,
  actions: NextUpActions & { startPickReasonId: string },
): TaskCells {
  switch (task.kind) {
    case 'issue':
      return issueCells(task, words, actions);
    case 'put_away':
      return putAwayCells(task, words, actions.onOpenPutAway);
    case 'count':
      return countCells(task, words, actions.onOpenCount);
  }
}

/** The two columns that can hold a dash point at the reason under the list. */
function NextUpTableHead({ assignedReasonId }: { assignedReasonId: string }) {
  const t = useMessages();
  return (
    <thead>
      <tr>
        <th scope="col">{t('inventory.home.nextUp.column.due')}</th>
        <th scope="col">{t('inventory.home.nextUp.column.task')}</th>
        <th scope="col">{t('inventory.home.nextUp.column.for')}</th>
        <th scope="col">{t('inventory.home.nextUp.column.from')}</th>
        <th scope="col">{t('inventory.home.nextUp.column.quantity')}</th>
        <th scope="col" aria-describedby={assignedReasonId}>
          {t('inventory.home.nextUp.column.assigned')}
        </th>
        <th scope="col" aria-describedby={assignedReasonId}>
          {t('inventory.home.nextUp.column.action')}
        </th>
      </tr>
    </thead>
  );
}

function NextUpTable({
  tasks,
  hasMoreCounts,
  ...actions
}: {
  tasks: readonly NextUpTask[];
  /** Counts wait on a page that was not read. */
  hasMoreCounts: boolean;
} & NextUpActions) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const assignedReasonId = useId();
  const startPickReasonId = useId();
  const shownTasks = tasks.slice(0, TASKS_SHOWN);
  const more = tasks.length - TASKS_SHOWN;
  const isPickOff =
    actions.onStartPick === undefined &&
    shownTasks.some((task) => task.kind === 'issue' && task.canPick);
  return (
    <>
      <PlanTableCard label={t('inventory.home.nextUp.table')} rows="compact">
        <table className="lq-plan-table" aria-label={t('inventory.home.nextUp.table')}>
          <NextUpTableHead assignedReasonId={assignedReasonId} />
          <tbody>
            {shownTasks.map((task) => {
              const cells = cellsOf(task, { t, formatDateTime }, { ...actions, startPickReasonId });
              return (
                <tr key={cells.key}>
                  <td>{cells.due}</td>
                  <td>{t(`inventory.home.nextUp.taskType.${task.kind}`)}</td>
                  <td>{cells.subject}</td>
                  <td>{cells.from}</td>
                  <td>{cells.quantity}</td>
                  <td>{textOrDash(null)}</td>
                  <td>{cells.action ?? textOrDash(null)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </PlanTableCard>
      {more > 0 && (
        <p className="lq-section-note">
          {t('inventory.home.nextUp.more', { count: hasMoreCounts ? `${more}+` : more })}
        </p>
      )}
      {isPickOff && (
        <p id={startPickReasonId} className="lq-section-note">
          {t('inventory.home.nextUp.startPickReason')}
        </p>
      )}
      <p id={assignedReasonId} className="lq-section-note">
        {t('inventory.home.nextUp.assignedReason')}
      </p>
    </>
  );
}

const noAccessKeys = {
  issue: 'inventory.home.nextUp.noAccess.issue',
  count: 'inventory.home.nextUp.noAccess.count',
} as const satisfies Record<Exclude<NextUpKind, 'put_away'>, MessageKey>;

/** What a read that gave no work says: that it failed, or the access it needs. */
function missingKey(kind: NextUpKind, read: HomeRead<unknown>): MessageKey | null {
  if (read.kind === 'failed') return `inventory.home.nextUp.failed.${kind}`;
  // The home always has the put-away read, so it never lacks access.
  if (read.kind === 'noAccess' && kind !== 'put_away') return noAccessKeys[kind];
  return null;
}

function tasksOf<Value>(
  read: HomeRead<Value>,
  toTasks: (value: Value) => NextUpTask[],
): NextUpTask[] {
  return read.kind === 'ready' ? toTasks(read.value) : [];
}

/** The next work of the store in order: requests by date, then put-away by age, then counts. */
export function NextUpCard({ work, ...actions }: NextUpCardProps) {
  const t = useMessages();
  const [chosen, setChosen] = useState<NextUpKind | 'all'>('all');
  const reads: Record<NextUpKind, HomeRead<unknown>> = {
    issue: work.requestLines,
    put_away: work.putAway,
    count: work.openCounts,
  };
  const kinds = KINDS.filter((kind) => chosen === 'all' || chosen === kind);
  const tasks = [
    ...tasksOf(work.requestLines, issueTasks),
    ...tasksOf(work.putAway, ({ rows }) => putAwayTasks(rows)),
    ...tasksOf(work.openCounts, ({ rows }) => countTasks(rows)),
  ].filter((task) => kinds.includes(task.kind));
  const hasMoreCounts =
    kinds.includes('count') && work.openCounts.kind === 'ready' && work.openCounts.value.hasMore;
  const isLoading = kinds.some((kind) => reads[kind].kind === 'loading');
  const missing = kinds.flatMap((kind) => missingKey(kind, reads[kind]) ?? []);

  return (
    <SectionCard
      title={t('inventory.home.nextUp.title')}
      headerEnd={
        <ChipTabs
          aria-label={t('inventory.home.nextUp.taskType.label')}
          items={(['all', ...KINDS] as const).map((key) => ({
            key,
            label: t(`inventory.home.nextUp.taskType.${key}`),
          }))}
          active={chosen}
          onChange={setChosen}
        />
      }
    >
      {isLoading && <LoadingState />}
      {!isLoading && tasks.length > 0 && (
        <NextUpTable tasks={tasks} hasMoreCounts={hasMoreCounts} {...actions} />
      )}
      {!isLoading && tasks.length === 0 && missing.length === 0 && (
        <EmptyState
          kind="all-done"
          titleKey={
            chosen === 'all' ? 'inventory.home.nextUp.empty' : 'inventory.home.nextUp.emptyKind'
          }
          compact
        />
      )}
      {missing.map((key) => (
        <p key={key} className="lq-section-note">
          {t(key)}
        </p>
      ))}
    </SectionCard>
  );
}
