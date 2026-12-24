import { useCallback, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { InboundSummary, ReportPeriod, WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { httpIntegrationApi } from '@loomtiq/integration/ui';
import {
  httpInventoryMeasuresApi,
  httpInventoryReadApi,
  StockByStateCard,
  type StockByStateCardProps,
} from '@loomtiq/inventory/ui';
import {
  httpPurchasingApi,
  httpPurchasingMeasuresApi,
  type PurchasingReadApi,
} from '@loomtiq/purchasing/ui';
import { httpQualityApi, tileFigure, type QualityReadApi } from '@loomtiq/quality/ui';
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
import { runsAddress } from '../integration/connector-addresses';
import { allows } from '../registry';
import { ExecutiveTiles } from './executive-tiles';
import { PeriodFilter } from './period-filter';

const crumbs: Crumb[] = [{ labelKey: 'nav.overview' }, { labelKey: 'nav.overview.executive' }];

/** The states still waiting for someone, in the order the work moves through them. */
const openStates = ['requested', 'ready', 'in_progress', 'awaiting_decision'] as const;
/** The counts come with every page of the worklist, so the smallest page is enough. */
const COUNTS_PAGE_SIZE = 1;
const DECISION_ROWS = 5;
const WORKLIST_PATH = '/quality/worklist';
const INBOUND_PATH = '/purchasing/inbound';
const STOCK_PATH = '/inventory/stock';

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
            value: textOrDash(tileFigure(countsByState, state)),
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
  const [receivingMeasures] = useState(() => httpPurchasingMeasuresApi());
  const [stockMeasures] = useState(() => httpInventoryMeasuresApi());
  const [integration] = useState(() => httpIntegrationApi());
  return { purchasing, quality, inventory, receivingMeasures, stockMeasures, integration };
}

interface ExecutiveRights {
  canSeeArrivals: boolean;
  canSeeInspections: boolean;
  canSeeStock: boolean;
  canDecide: boolean;
  canSeePostings: boolean;
}

/** The reads need the exact view action the server checks; any action on the screen is not enough. */
function useExecutiveRights(): ExecutiveRights {
  const { menu } = useSession();
  return {
    canSeeArrivals: allows(menu, 'purchasing.expected-receipt.view'),
    canSeeInspections: allows(menu, 'quality.request.view'),
    canSeeStock: allows(menu, 'inventory.stock.view'),
    canDecide: allows(menu, 'quality.disposition.save'),
    canSeePostings: allows(menu, 'integration.delivery.view'),
  };
}

interface ExecutiveCardsProps {
  apis: ReturnType<typeof useExecutiveApis>;
  rights: ExecutiveRights;
  onOpenPath: (path: string) => void;
}

function ExecutiveCards({ apis, rights, onOpenPath }: ExecutiveCardsProps) {
  const openDecision = (requestId: string) => {
    onOpenPath(`/quality/requests/${encodeURIComponent(requestId)}`);
  };
  const openStockState = (stateKey: string) => {
    onOpenPath(`${STOCK_PATH}?state=${encodeURIComponent(stateKey)}`);
  };
  const openWorklist = () => {
    onOpenPath(WORKLIST_PATH);
  };
  return (
    <>
      <ColumnPair
        first={rights.canSeeArrivals ? <ArrivalsCard api={apis.purchasing} /> : null}
        second={rights.canSeeInspections ? <InspectionCard api={apis.quality} /> : null}
      />
      <ColumnPair
        first={
          rights.canSeeStock ? (
            <StockCard api={apis.inventory} onOpenState={openStockState} />
          ) : null
        }
        second={
          rights.canSeeInspections ? (
            <DecisionsCard
              api={apis.quality}
              onOpenDecision={rights.canDecide ? openDecision : undefined}
              onOpenWorklist={openWorklist}
            />
          ) : null
        }
      />
    </>
  );
}

/** Route chunk. The figures a manager looks at first; each tile and card needs its own grant. */
export default function ExecutivePage() {
  const t = useMessages();
  const navigate = useNavigate();
  const apis = useExecutiveApis();
  const rights = useExecutiveRights();
  const branchId = useSession().menu?.activeBranchId;
  const [period, setPeriod] = useState<ReportPeriod>('last_30_days');
  const canSeeTiles = rights.canSeeArrivals || rights.canSeeStock || rights.canSeePostings;
  if (!canSeeTiles && !rights.canSeeInspections) {
    return <AccessDenied code="AUTH-005" />;
  }
  const openPath = (path: string) => {
    void navigate(path);
  };
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="nav.overview.executive"
      subtitle={t('overview.executive.subtitle')}
      actions={
        rights.canSeeArrivals ? <PeriodFilter period={period} onChange={setPeriod} /> : undefined
      }
    >
      {canSeeTiles ? (
        <ExecutiveTiles
          period={period}
          receivingApi={rights.canSeeArrivals ? apis.receivingMeasures : undefined}
          stockApi={rights.canSeeStock ? apis.stockMeasures : undefined}
          postings={
            rights.canSeePostings && branchId
              ? {
                  api: apis.integration,
                  branchId,
                  onOpen: (connectionId) => {
                    openPath(runsAddress(connectionId));
                  },
                }
              : undefined
          }
          onOpenInbound={() => {
            openPath(INBOUND_PATH);
          }}
          onOpenStock={() => {
            openPath(STOCK_PATH);
          }}
        />
      ) : null}
      <ExecutiveCards apis={apis} rights={rights} onOpenPath={openPath} />
      <p className="lq-section-note">{t('overview.executive.missing')}</p>
    </PageFrame>
  );
}
