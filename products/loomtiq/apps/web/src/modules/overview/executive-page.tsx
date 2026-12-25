import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ReportPeriod } from '@loomtiq/contracts';
import { httpIntegrationApi } from '@loomtiq/integration/ui';
import {
  httpInventoryMeasuresApi,
  httpInventoryReadApi,
  httpStockCountApi,
  StockShareCard,
  type StockShareCardProps,
  type StockShareRead,
} from '@loomtiq/inventory/ui';
import { httpPurchasingApi, httpPurchasingMeasuresApi } from '@loomtiq/purchasing/ui';
import { httpQualityApi } from '@loomtiq/quality/ui';
import { ColumnPair } from '@loomtiq/ui/form';
import {
  AccessDenied,
  PageFrame,
  useMessages,
  type Crumb,
  type PageFrameProps,
} from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { knownBranchName } from '../../shell/scope-view';
import { allows } from '../registry';
import { DecisionsCard } from './decisions-card';
import { DockToStockCard } from './dock-to-stock-card';
import { ExecutiveFilters } from './executive-filters';
import { stockByStateRows } from './executive-export-rows';
import { executivePaths, type OpenPath } from './executive-paths';
import { ExecutiveTiles } from './executive-tiles';
import { TellPageProvider, useExportedPart } from './exported-figures';
import { useRetry } from './loaded-card';
import type { DecisionRights } from './open-decisions';
import { PipelineCard } from './pipeline-card';
import { useExecutiveExport } from './use-executive-export';

const crumbs: Crumb[] = [{ labelKey: 'nav.overview' }, { labelKey: 'nav.overview.executive' }];

function StockCard(props: Omit<StockShareCardProps, 'onRetry' | 'onRead'>) {
  const t = useMessages();
  const { attempt, retry } = useRetry();
  const [read, setRead] = useState<StockShareRead>({ kind: 'loading' });
  useExportedPart('stockByState', read, (shares) => stockByStateRows(t, shares));
  return <StockShareCard key={attempt} {...props} onRetry={retry} onRead={setRead} />;
}

/** The API clients, made once for each time the page opens. */
function useExecutiveApis() {
  const [purchasing] = useState(() => httpPurchasingApi());
  const [quality] = useState(() => httpQualityApi());
  const [inventory] = useState(() => httpInventoryReadApi());
  const [receivingMeasures] = useState(() => httpPurchasingMeasuresApi());
  const [inventoryMeasures] = useState(() => httpInventoryMeasuresApi());
  const [stockCounts] = useState(() => httpStockCountApi());
  const [integration] = useState(() => httpIntegrationApi());
  return {
    purchasing,
    quality,
    inventory,
    receivingMeasures,
    inventoryMeasures,
    stockCounts,
    integration,
  };
}

interface ExecutiveRights extends DecisionRights {
  canSeeArrivals: boolean;
  canSeeInspections: boolean;
  canSeeStock: boolean;
  canSeeStockCounts: boolean;
  canSeePostings: boolean;
}

/** The reads need the exact view action the server checks; any action on the screen is not enough. */
function useExecutiveRights(): ExecutiveRights {
  const { menu } = useSession();
  return {
    canSeeArrivals: allows(menu, 'purchasing.expected-receipt.view'),
    canSeeInspections: allows(menu, 'quality.request.view'),
    canSeeStock: allows(menu, 'inventory.stock.view'),
    canSeeStockCounts: allows(menu, 'inventory.stock-count.view'),
    canDecideLots: allows(menu, 'quality.disposition.save'),
    canOpenReceipts: allows(menu, 'purchasing.goods-receipt.view'),
    canSeePostings: allows(menu, 'integration.delivery.view'),
  };
}

interface ExecutiveChartsProps {
  apis: ReturnType<typeof useExecutiveApis>;
  rights: ExecutiveRights;
}

function ExecutiveCharts({ apis, rights }: ExecutiveChartsProps) {
  if (!rights.canSeeArrivals && !rights.canSeeStock) {
    return null;
  }
  const arrivalsApi = rights.canSeeArrivals ? apis.receivingMeasures : undefined;
  return (
    <ColumnPair
      first={arrivalsApi ? <DockToStockCard api={arrivalsApi} /> : null}
      second={
        <PipelineCard
          arrivalsApi={arrivalsApi}
          stockApi={rights.canSeeStock ? apis.inventoryMeasures : undefined}
        />
      }
    />
  );
}

interface ExecutiveCardsProps extends ExecutiveChartsProps {
  onOpenPath: OpenPath;
}

function ExecutiveCards({ apis, rights, onOpenPath }: ExecutiveCardsProps) {
  const canSeeDecisions =
    rights.canSeeInspections ||
    rights.canSeeArrivals ||
    rights.canSeeStockCounts ||
    rights.canSeePostings;
  const openStockState = (stateKey: string) => {
    onOpenPath(`${executivePaths.stock}?state=${encodeURIComponent(stateKey)}`);
  };
  return (
    <ColumnPair
      first={
        rights.canSeeStock ? <StockCard api={apis.inventory} onOpenState={openStockState} /> : null
      }
      second={
        canSeeDecisions ? (
          <DecisionsCard
            lotApi={rights.canSeeInspections ? apis.quality : undefined}
            receiptApi={rights.canSeeArrivals ? apis.purchasing : undefined}
            countApi={rights.canSeeStockCounts ? apis.stockCounts : undefined}
            postingApi={rights.canSeePostings ? apis.integration : undefined}
            rights={rights}
            onOpenPath={onOpenPath}
          />
        ) : null
      }
    />
  );
}

/** The page says which branch it is about, once that branch's name has loaded. */
function pageTitle(branch?: string): Pick<PageFrameProps, 'titleKey' | 'titleVars'> {
  return branch === undefined
    ? { titleKey: 'overview.executive.title' }
    : { titleKey: 'overview.executive.titleOf', titleVars: { branch } };
}

/** Route chunk. The figures a manager looks at first; each tile and card needs its own grant. */
export default function ExecutivePage() {
  const t = useMessages();
  const navigate = useNavigate();
  const apis = useExecutiveApis();
  const rights = useExecutiveRights();
  const { menu } = useSession();
  const branchId = menu?.activeBranchId;
  const branchName = menu && branchId ? knownBranchName(menu, branchId) : undefined;
  const [period, setPeriod] = useState<ReportPeriod>('last_30_days');
  const canSeePeriodMeasure =
    rights.canSeeArrivals || rights.canSeeInspections || rights.canSeeStockCounts;
  const shownPeriod = canSeePeriodMeasure ? period : undefined;
  const { tellPage, awaitNewPeriod, isComplete, saveFigures } = useExecutiveExport(shownPeriod);
  if (!canSeePeriodMeasure && !rights.canSeeStock && !rights.canSeePostings) {
    return <AccessDenied code="AUTH-005" />;
  }
  const changePeriod = (chosen: ReportPeriod) => {
    awaitNewPeriod();
    setPeriod(chosen);
  };
  const openPath = (path: string) => {
    void navigate(path);
  };
  return (
    <PageFrame
      crumbs={crumbs}
      {...pageTitle(branchName)}
      subtitle={t('overview.executive.subtitle')}
      actions={
        <ExecutiveFilters
          period={shownPeriod}
          onPeriodChange={changePeriod}
          canExport={isComplete}
          onExport={saveFigures}
        />
      }
    >
      <TellPageProvider tellPage={tellPage}>
        <ExecutiveTiles
          period={period}
          receivingApi={rights.canSeeArrivals ? apis.receivingMeasures : undefined}
          qualityApi={rights.canSeeInspections ? apis.quality : undefined}
          stockApi={rights.canSeeStock ? apis.inventoryMeasures : undefined}
          countApi={rights.canSeeStockCounts ? apis.inventoryMeasures : undefined}
          postings={
            rights.canSeePostings && branchId ? { api: apis.integration, branchId } : undefined
          }
          onOpenPath={openPath}
        />
        <ExecutiveCharts apis={apis} rights={rights} />
        <ExecutiveCards apis={apis} rights={rights} onOpenPath={openPath} />
      </TellPageProvider>
    </PageFrame>
  );
}
