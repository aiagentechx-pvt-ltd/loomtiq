import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ReportPeriod } from '@loomtiq/contracts';
import { httpIntegrationApi } from '@loomtiq/integration/ui';
import {
  httpInventoryMeasuresApi,
  httpInventoryReadApi,
  httpStockCountApi,
  StockByStateCard,
  type StockByStateCardProps,
  type StockByStateRead,
} from '@loomtiq/inventory/ui';
import { httpPurchasingApi, httpPurchasingMeasuresApi } from '@loomtiq/purchasing/ui';
import { httpQualityApi } from '@loomtiq/quality/ui';
import { ColumnPair } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import { DecisionsCard } from './decisions-card';
import { DockToStockCard } from './dock-to-stock-card';
import { ExecutiveFilters } from './executive-filters';
import { stockByStateRows } from './executive-export-rows';
import { executivePaths } from './executive-paths';
import { ExecutiveTiles } from './executive-tiles';
import { ExportedFigures, useExportedPart } from './exported-figures';
import { useRetry } from './loaded-card';
import type { DecisionRights } from './open-decisions';
import { PipelineCard } from './pipeline-card';
import { useExecutiveExport } from './use-executive-export';

const crumbs: Crumb[] = [{ labelKey: 'nav.overview' }, { labelKey: 'nav.overview.executive' }];

function StockCard(props: Omit<StockByStateCardProps, 'onRetry' | 'onRead'>) {
  const { attempt, retry } = useRetry();
  const [read, setRead] = useState<StockByStateRead>({ kind: 'loading' });
  useExportedPart('stockByState', read, stockByStateRows);
  return <StockByStateCard key={attempt} {...props} onRetry={retry} onRead={setRead} />;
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
  onOpenPath: (path: string) => void;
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

/** Route chunk. The figures a manager looks at first; each tile and card needs its own grant. */
export default function ExecutivePage() {
  const t = useMessages();
  const navigate = useNavigate();
  const apis = useExecutiveApis();
  const rights = useExecutiveRights();
  const branchId = useSession().menu?.activeBranchId;
  const [period, setPeriod] = useState<ReportPeriod>('last_30_days');
  const canSeePeriodMeasure =
    rights.canSeeArrivals || rights.canSeeInspections || rights.canSeeStockCounts;
  const shownPeriod = canSeePeriodMeasure ? period : undefined;
  const { tellPage, isComplete, saveFigures } = useExecutiveExport(shownPeriod);
  if (!canSeePeriodMeasure && !rights.canSeeStock && !rights.canSeePostings) {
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
        <ExecutiveFilters
          period={shownPeriod}
          onPeriodChange={setPeriod}
          canExport={isComplete}
          onExport={saveFigures}
        />
      }
    >
      <ExportedFigures tellPage={tellPage}>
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
      </ExportedFigures>
    </PageFrame>
  );
}
