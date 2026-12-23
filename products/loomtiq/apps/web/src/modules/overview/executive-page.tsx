import { useCallback, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { InboundSummary, WorklistPage, WorklistRow } from '@loomtiq/contracts';
import {
  httpInventoryReadApi,
  StockByStateCard,
  type StockByStateCardProps,
} from '@loomtiq/inventory/ui';
import { httpPurchasingApi, type PurchasingReadApi } from '@loomtiq/purchasing/ui';
import { httpQualityApi, type QualityReadApi } from '@loomtiq/quality/ui';
import {
  Button,
  ColumnPair,
  EmptyState,
  ErrorState,
  FactList,
  formatPlainDate,
  LoadingState,
  SectionCard,
  textOrDash,
  useLoaded,
} from '@loomtiq/ui/form';
import {
  AccessDenied,
  PageFrame,
  useMessages,
  type Crumb,
  type MessageKey,
} from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows } from '../registry';

const crumbs: Crumb[] = [{ labelKey: 'nav.overview' }, { labelKey: 'nav.overview.executive' }];

/** The states still waiting for someone, in the order the work moves through them. */
const openStates = ['requested', 'ready', 'in_progress', 'awaiting_decision'] as const;
/** The counts come with every page of the worklist, so the smallest page is enough. */
const COUNTS_PAGE_SIZE = 1;
const DECISION_ROWS = 5;

type InboundSummaryApi = Pick<PurchasingReadApi, 'inboundSummary'>;
type WorklistApi = Pick<QualityReadApi, 'worklist'>;

interface CardBodyProps<Value> {
  /** Wrap it in `useCallback`, as `useLoaded` asks. */
  load: () => Promise<Value>;
  errorKey: MessageKey;
  children: (value: Value) => ReactNode;
}

function CardBody<Value>({
  load,
  errorKey,
  onRetry,
  children,
}: CardBodyProps<Value> & { onRetry: () => void }) {
  const read = useLoaded(load);
  if (read.kind === 'loading') {
    return <LoadingState />;
  }
  if (read.kind === 'failed') {
    return <ErrorState titleKey={errorKey} onRetry={onRetry} />;
  }
  return children(read.value);
}

/** How often the person asked to try again. As a key it mounts its card anew, so that card alone reads again. */
function useRetry() {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setAttempt((previous) => previous + 1);
  };
  return { attempt, retry };
}

interface LoadedCardProps<Value> extends CardBodyProps<Value> {
  titleKey: MessageKey;
  headerEnd: ReactNode;
}

/** A card over one read, with that read's own loading and failed states. */
function LoadedCard<Value>({ titleKey, headerEnd, ...body }: LoadedCardProps<Value>) {
  const t = useMessages();
  const { attempt, retry } = useRetry();
  return (
    <SectionCard title={t(titleKey)} headerEnd={headerEnd}>
      <CardBody key={attempt} {...body} onRetry={retry} />
    </SectionCard>
  );
}

function ArrivalsCard({ api }: { api: InboundSummaryApi }) {
  const t = useMessages();
  const load = useCallback(() => api.inboundSummary(), [api]);
  return (
    <LoadedCard<InboundSummary>
      titleKey="overview.executive.arrivals.title"
      headerEnd={t('overview.executive.arrivals.unit')}
      load={load}
      errorKey="overview.executive.arrivals.error"
    >
      {(summary) => (
        <FactList
          entries={[
            {
              key: 'expectedToday',
              label: t('purchasing.summary.expectedToday'),
              value: String(summary.expectedToday),
            },
            {
              key: 'overdue',
              label: t('overview.executive.arrivals.overdue'),
              value: String(summary.overdue),
            },
            {
              key: 'unloading',
              label: t('purchasing.stage.unloading'),
              value: String(summary.unloading),
            },
          ]}
        />
      )}
    </LoadedCard>
  );
}

/** The count of a state, or a dash when the worklist gives none: never a zero standing in for it. */
function countText(
  countsByState: WorklistPage['countsByState'],
  state: (typeof openStates)[number],
): string {
  const entry = countsByState.find((candidate) => candidate.state === state);
  return textOrDash(entry === undefined ? null : String(entry.count));
}

function InspectionCard({ api }: { api: WorklistApi }) {
  const t = useMessages();
  const load = useCallback(() => api.worklist({ pageSize: COUNTS_PAGE_SIZE }), [api]);
  return (
    <LoadedCard<WorklistPage>
      titleKey="overview.executive.inspection.title"
      headerEnd={t('overview.executive.inspection.unit')}
      load={load}
      errorKey="quality.error.load"
    >
      {({ countsByState }) => (
        <FactList
          entries={openStates.map((state) => ({
            key: state,
            label: t(`quality.state.${state}`),
            value: countText(countsByState, state),
          }))}
        />
      )}
    </LoadedCard>
  );
}

interface DecisionTableProps {
  rows: readonly WorklistRow[];
  /** Opens a request's decision page; without it the numbers are plain text. */
  onOpenDecision?: (requestId: string) => void;
}

function DecisionTable({ rows, onOpenDecision }: DecisionTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('overview.executive.decisions.title')}>
      <thead>
        <tr>
          <th scope="col">{t('overview.executive.decisions.request')}</th>
          <th scope="col">{t('overview.executive.decisions.item')}</th>
          <th scope="col">{t('overview.executive.decisions.due')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ requestId, number, item, dueDate }) => (
          <tr key={requestId}>
            <td>
              {onOpenDecision ? (
                <Button
                  kind="link"
                  size="small"
                  onClick={() => {
                    onOpenDecision(requestId);
                  }}
                >
                  {number}
                </Button>
              ) : (
                number
              )}
            </td>
            <td>{item.name}</td>
            <td>{textOrDash(dueDate === null ? null : formatPlainDate(dueDate))}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface DecisionsCardProps extends Pick<DecisionTableProps, 'onOpenDecision'> {
  api: WorklistApi;
  onOpenWorklist: () => void;
}

function DecisionsCard({ api, onOpenDecision, onOpenWorklist }: DecisionsCardProps) {
  const t = useMessages();
  const load = useCallback(
    () => api.worklist({ state: 'awaiting_decision', pageSize: DECISION_ROWS }),
    [api],
  );
  return (
    <LoadedCard<WorklistPage>
      titleKey="overview.executive.decisions.title"
      headerEnd={
        <Button kind="link" size="small" onClick={onOpenWorklist}>
          {t('overview.executive.decisions.openWorklist')}
        </Button>
      }
      load={load}
      errorKey="quality.error.load"
    >
      {({ rows }) =>
        rows.length === 0 ? (
          <EmptyState kind="nothing-yet" titleKey="overview.executive.decisions.empty" compact />
        ) : (
          <DecisionTable rows={rows} onOpenDecision={onOpenDecision} />
        )
      }
    </LoadedCard>
  );
}

function StockCard(props: Omit<StockByStateCardProps, 'onRetry'>) {
  const { attempt, retry } = useRetry();
  return <StockByStateCard key={attempt} {...props} onRetry={retry} />;
}

/** The API clients, made once for each time the page opens. */
function useExecutiveApis() {
  const [purchasing] = useState(() => httpPurchasingApi());
  const [quality] = useState(() => httpQualityApi());
  const [inventory] = useState(() => httpInventoryReadApi());
  return { purchasing, quality, inventory };
}

/** Route chunk. The counts a manager looks at first, from reads that exist; each card needs its own grant. */
export default function ExecutivePage() {
  const t = useMessages();
  const { menu } = useSession();
  const navigate = useNavigate();
  const apis = useExecutiveApis();
  // The reads need the exact view action the server checks; any action on the screen is not enough.
  const canSeeArrivals = allows(menu, 'purchasing.expected-receipt.view');
  const canSeeInspections = allows(menu, 'quality.request.view');
  const canSeeStock = allows(menu, 'inventory.stock.view');
  if (!canSeeArrivals && !canSeeInspections && !canSeeStock) {
    return <AccessDenied code="AUTH-005" />;
  }
  const open = (path: string) => {
    void navigate(path);
  };
  const openDecision = (requestId: string) => {
    open(`/quality/requests/${encodeURIComponent(requestId)}`);
  };
  const openStockState = (stateKey: string) => {
    open(`/inventory/stock?state=${encodeURIComponent(stateKey)}`);
  };
  const openWorklist = () => {
    open('/quality/worklist');
  };
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.overview.executive"
      subtitle={t('overview.executive.subtitle')}
    >
      <ColumnPair
        first={canSeeArrivals ? <ArrivalsCard api={apis.purchasing} /> : null}
        second={canSeeInspections ? <InspectionCard api={apis.quality} /> : null}
      />
      <ColumnPair
        first={canSeeStock ? <StockCard api={apis.inventory} onOpenState={openStockState} /> : null}
        second={
          canSeeInspections ? (
            <DecisionsCard
              api={apis.quality}
              onOpenDecision={allows(menu, 'quality.disposition.save') ? openDecision : undefined}
              onOpenWorklist={openWorklist}
            />
          ) : null
        }
      />
      <p className="lq-section-note">{t('overview.executive.missing')}</p>
    </PageFrame>
  );
}
