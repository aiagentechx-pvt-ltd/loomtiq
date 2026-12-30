import { ColumnPair, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { QualityTrendCard } from './quality-trend-card';
import { lateStartText } from './supplier-quality-figures';
import { SupplierQualityTable } from './supplier-quality-table';
import { SupplierQualityTiles } from './supplier-quality-tiles';
import { TopDefectsCard } from './top-defects-card';
import type { SupplierQualityReport } from './use-supplier-quality';

/** Months before the first figure are no months without lots, so the page says from when it has any. */
function LateStart({ report: { suppliers } }: SupplierQualityScreenProps) {
  const t = useMessages();
  const words = suppliers.read.kind === 'ready' ? lateStartText(t, suppliers.read.value) : null;
  return words === null ? null : <InlineAlert tone="info" title={words} />;
}

export interface SupplierQualityScreenProps {
  /** From `useSupplierQuality`, shared with the page's header so that its file has the same figures. */
  report: SupplierQualityReport;
}

/** Which suppliers deliver good lots, how the lots did week by week, and what was wrong with them. */
export function SupplierQualityScreen({ report }: SupplierQualityScreenProps) {
  return (
    <>
      <LateStart report={report} />
      <SupplierQualityTiles report={report} />
      <SupplierQualityTable report={report} />
      <ColumnPair
        first={<QualityTrendCard report={report} />}
        second={<TopDefectsCard report={report} />}
      />
    </>
  );
}
