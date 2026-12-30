import type { HeadlineMeasure, QualityScoreTrend, SupplierQualityRow } from '@loomtiq/contracts';
import { DisabledReason, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { averageText, countText, percentText, scoreText } from './supplier-quality-figures';
import { QualityCard } from './supplier-quality-card';
import type { SupplierQualityReport } from './use-supplier-quality';

const TREND_ARROWS: Record<QualityScoreTrend, string> = {
  improving: '▲ ',
  steady: '',
  worsening: '▼ ',
};

function TrendWords({ trend }: { trend: QualityScoreTrend | null }) {
  const t = useMessages();
  if (trend === null) {
    return textOrDash(null);
  }
  return (
    <>
      <span aria-hidden="true">{TREND_ARROWS[trend]}</span>
      {t(`quality.mis.trend.${trend}`)}
    </>
  );
}

interface SupplierRowProps {
  row: SupplierQualityRow;
  measure: HeadlineMeasure | null;
  isChosen: boolean;
  onSupplierChange: SupplierQualityReport['onSupplierChange'];
}

function SupplierRow({ row, measure, isChosen, onSupplierChange }: SupplierRowProps) {
  const t = useMessages();
  const { lots, firstPass, headline } = row.figures.current;
  const firstPassYield = percentText(firstPass.passed, firstPass.decided);
  return (
    <tr aria-selected={isChosen ? true : undefined}>
      <td>
        {/* A second press goes back to the figures of every supplier. */}
        <button
          type="button"
          className="lq-code-link"
          aria-pressed={isChosen}
          onClick={() => {
            onSupplierChange(isChosen ? undefined : row.supplier.id);
          }}
        >
          {row.supplier.name}
        </button>
      </td>
      <td className="lq-qty">{countText(lots.inspected)}</td>
      <td className="lq-qty">
        {firstPassYield === null
          ? textOrDash(null)
          : t('quality.mis.percent', { figure: firstPassYield })}
      </td>
      <td className="lq-qty">{textOrDash(averageText(headline.average, measure))}</td>
      <td className="lq-qty">{countText(lots.rejected)}</td>
      <td className="lq-qty">{textOrDash(scoreText(row))}</td>
      <td>
        <TrendWords trend={row.trend} />
      </td>
    </tr>
  );
}

function SupplierHeaders({ measure }: { measure: HeadlineMeasure | null }) {
  const t = useMessages();
  const figures = [
    t('quality.mis.column.lots'),
    t('quality.mis.tile.firstPass'),
    measure?.label ?? t('quality.mis.average'),
    t('quality.mis.column.rejected'),
    t('quality.mis.column.score'),
  ];
  return (
    <tr>
      <th scope="col">{t('quality.mis.column.supplier')}</th>
      {figures.map((figure) => (
        <th key={figure} scope="col" className="lq-qty">
          {figure}
        </th>
      ))}
      <th scope="col">{t('quality.mis.column.trend')}</th>
    </tr>
  );
}

/** The suppliers in the order of the server: the best score first, then those without one. */
export function SupplierQualityTable({ report }: { report: SupplierQualityReport }) {
  const t = useMessages();
  return (
    <QualityCard
      title={t('quality.mis.suppliers.title')}
      headerEnd={t('quality.mis.suppliers.scope')}
      errorKey="quality.mis.suppliers.error"
      part={report.suppliers}
      emptyKeyOf={({ suppliers }) =>
        suppliers.length === 0 ? 'quality.mis.suppliers.empty' : null
      }
    >
      {({ suppliers, headlineMeasure }) => (
        <>
          <table className="lq-plan-table" aria-label={t('quality.mis.suppliers.title')}>
            <thead>
              <SupplierHeaders measure={headlineMeasure} />
            </thead>
            <tbody>
              {suppliers.map((row) => (
                <SupplierRow
                  key={row.supplier.id}
                  row={row}
                  measure={headlineMeasure}
                  isChosen={row.supplier.id === report.supplierId}
                  onSupplierChange={report.onSupplierChange}
                />
              ))}
            </tbody>
          </table>
          <DisabledReason reason={t('quality.mis.shade.reason')}>
            {t('quality.mis.shade')}
          </DisabledReason>
        </>
      )}
    </QualityCard>
  );
}
