import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { qualityTrendQuerySchema } from '@loomtiq/contracts';
import { todayPlainDate } from '@loomtiq/org/ui';
import {
  httpSupplierQualityApi,
  SupplierQualityActions,
  SupplierQualityScreen,
  useSupplierQuality,
} from '@loomtiq/quality/ui';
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

const crumbs: Crumb[] = [{ labelKey: 'nav.quality' }, { labelKey: 'nav.quality.suppliers' }];

const params = { months: 'months', supplier: 'supplier' } as const;
const { months: monthsSchema, supplierId: supplierIdSchema } = qualityTrendQuerySchema.shape;

/** The filters are in the address, so that a link or a reload keeps them. */
function useFilterParams() {
  const [searchParams, setSearchParams] = useSearchParams();
  // An address can hold anything. What the server would refuse counts as not chosen.
  const months =
    monthsSchema.safeParse(searchParams.get(params.months)).data ?? monthsSchema.parse(undefined);
  // The server writes ids in small letters, and a typed address may not.
  const supplierId = supplierIdSchema
    .safeParse(searchParams.get(params.supplier))
    .data?.toLowerCase();

  const changeParam = (name: string, value: string | undefined) => {
    const nextParams = new URLSearchParams(searchParams);
    if (value === undefined) {
      nextParams.delete(name);
    } else {
      nextParams.set(name, value);
    }
    setSearchParams(nextParams, { replace: true });
  };
  return {
    months,
    supplierId,
    onMonthsChange: (chosen: number) => {
      changeParam(params.months, String(chosen));
    },
    onSupplierChange: (chosen: string | undefined) => {
      changeParam(params.supplier, chosen);
    },
  };
}

function SupplierQualityOfBranch({ menu }: { menu: MenuResponse }) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [today] = useState(() => todayPlainDate(timeZone));
  const [api] = useState(() => httpSupplierQualityApi());
  const report = useSupplierQuality({ api, ...useFilterParams() });
  const branchId = menu.activeBranchId;
  return (
    <PageFrame
      crumbs={crumbs}
      titleKey="quality.mis.title"
      subtitle={t('quality.mis.subtitle')}
      actions={
        <SupplierQualityActions
          report={report}
          // The branch's id until its name has loaded; empty when the person works in no branch.
          branchName={branchId === null ? '' : branchName(menu, branchId)}
          businessDate={today}
        />
      }
    >
      <SupplierQualityScreen report={report} />
    </PageFrame>
  );
}

/** Route chunk. Which suppliers deliver good lots to the branch. */
export default function SupplierQualityPage() {
  const { menu } = useSession();
  if (!menu || !allows(menu, 'quality.request.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <SupplierQualityOfBranch menu={menu} />;
}
