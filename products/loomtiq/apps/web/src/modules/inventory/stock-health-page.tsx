import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { stockHealthDaysSchema } from '@loomtiq/contracts';
import {
  httpInventoryMeasuresApi,
  StockHealthActions,
  StockHealthScreen,
  useStockHealth,
} from '@loomtiq/inventory/ui';
import { todayPlainDate } from '@loomtiq/org/ui';
import {
  AccessDenied,
  PageFrame,
  useBranchClock,
  useMessages,
  type Crumb,
} from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { branchName } from '../../shell/scope-view';
import { allows } from '../registry';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.stockHealth' }];

const daysParam = 'days';

/** The days without a movement are in the address, so that a link or a reload keeps them. */
function useDaysParam() {
  const [searchParams, setSearchParams] = useSearchParams();
  // An address can hold anything. What is no number of days counts as none.
  const chosenDays = stockHealthDaysSchema.safeParse(Number(searchParams.get(daysParam))).data;

  const changeDays = (days: number | undefined) => {
    const nextParams = new URLSearchParams(searchParams);
    if (days === undefined) {
      nextParams.delete(daysParam);
    } else {
      nextParams.set(daysParam, String(days));
    }
    setSearchParams(nextParams, { replace: true });
  };
  return { chosenDays, changeDays };
}

function StockHealthOfBranch({ menu }: { menu: MenuResponse }) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [today] = useState(() => todayPlainDate(timeZone));
  const [api] = useState(() => httpInventoryMeasuresApi());
  const { chosenDays, changeDays } = useDaysParam();
  const health = useStockHealth({
    stockApi: api,
    countApi: allows(menu, 'inventory.stock-count.view') ? api : undefined,
    chosenDays,
    onDaysChange: changeDays,
  });
  const branchId = menu.activeBranchId;
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="inventory.mis.title"
      subtitle={t('inventory.mis.subtitle')}
      actions={
        <StockHealthActions
          health={health}
          branchName={branchId === null ? '' : branchName(menu, branchId)}
          businessDate={today}
        />
      }
    >
      <StockHealthScreen health={health} />
    </PageFrame>
  );
}

/** Route chunk. How old, how idle and how exact the stock of the branch is. */
export default function StockHealthPage() {
  const { menu } = useSession();
  if (!menu || !allows(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <StockHealthOfBranch menu={menu} />;
}
