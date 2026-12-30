import type { QualityTrend } from '@loomtiq/contracts';
import { BarList } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { defectShares, percentText } from './supplier-quality-figures';
import { QualityCard } from './supplier-quality-card';
import type { SupplierQualityReport } from './use-supplier-quality';

const NO_BAR = '0';

function DefectBars({ defects }: Pick<QualityTrend, 'defects'>) {
  const t = useMessages();
  const shares = defectShares(t, defects);
  const most = Math.max(...shares.map((share) => share.defects));
  return (
    <BarList
      shares="hidden"
      rows={shares.map(({ label, defects: count, percent }) => ({
        label,
        value: t('quality.mis.percent', { figure: percent }),
        // As the mockup draws it: the longest bar is full, and the others compare with it.
        percent: percentText(count, most) ?? NO_BAR,
      }))}
    />
  );
}

/** The defects found most often on the lots of the months chosen. */
export function TopDefectsCard({ report }: { report: SupplierQualityReport }) {
  const t = useMessages();
  return (
    <QualityCard
      title={t('quality.mis.defects.title')}
      headerEnd={t('quality.mis.defects.scope')}
      errorKey="quality.mis.defects.error"
      part={report.trend}
      emptyKeyOf={({ defects }) => (defects.total === 0 ? 'quality.mis.defects.empty' : null)}
    >
      {({ defects }) => <DefectBars defects={defects} />}
    </QualityCard>
  );
}
