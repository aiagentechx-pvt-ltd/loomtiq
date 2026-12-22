import type { InspectionUnitView } from '@loomtiq/contracts';
import {
  ChartLegend,
  EmptyState,
  InlineAlert,
  SectionCard,
  StatusChip,
  quantityText,
  textOrDash,
  type ChartLegendItem,
  type StatusChipProps,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { measureText } from './decision-header-facts';
import type { InspectionView } from './inspection-view';

type Verdict = NonNullable<InspectionUnitView['score']>['verdict'];

/** Every verdict has a word and a shape, so colour is never the only cue. */
const verdictLook = {
  pass: { key: 'quality.disposition.results.pass', tone: 'success', shape: 'circle' },
  within_tolerance: {
    key: 'quality.disposition.results.flagged',
    tone: 'warning',
    shape: 'triangle',
  },
  fail: { key: 'quality.disposition.results.fail', tone: 'error', shape: 'octagon' },
} as const satisfies Record<
  Verdict,
  { key: MessageKey; tone: StatusChipProps['tone']; shape: StatusChipProps['shape'] }
>;

const columnWords = [
  'quality.disposition.results.column.unit',
  'quality.disposition.results.column.quantity',
  'quality.disposition.results.column.measures',
  'quality.disposition.results.column.result',
] as const satisfies readonly MessageKey[];

export function UnitVerdict({ unit }: { unit: InspectionUnitView }) {
  const t = useMessages();
  if (unit.score === null) {
    return (
      <StatusChip tone="neutral" shape="dashed">
        {t('quality.disposition.results.open')}
      </StatusChip>
    );
  }
  const look = verdictLook[unit.score.verdict];
  return (
    <StatusChip tone={look.tone} shape={look.shape}>
      {t(look.key)}
    </StatusChip>
  );
}

function UnitRow({ unit, view }: { unit: InspectionUnitView; view: InspectionView }) {
  const measures = unit.score?.measures ?? [];
  return (
    <tr>
      <td>
        <strong>{unit.label}</strong>
      </td>
      <td className="lq-qty">{quantityText(unit.quantity)}</td>
      <td className="lq-qty">
        {textOrDash(
          measures
            .map((measure) => `${view.measureLabel(measure.code)} ${measureText(measure)}`)
            .join('; '),
        )}
      </td>
      <td>
        <UnitVerdict unit={unit} />
      </td>
    </tr>
  );
}

export interface TestResultsCardProps {
  /** Null while there is no inspection: the card then says there are no results and why. */
  view: InspectionView | null;
  /** The inspection could not be read; the card then says so above its empty message. */
  failed: boolean;
}

/** The table of results per sample unit. */
export function TestResultsCard({ view, failed }: TestResultsCardProps) {
  const t = useMessages();
  const legend: ChartLegendItem[] = [
    { label: t('quality.disposition.results.pass'), swatch: { tone: 'teal', fill: 'soft' } },
    { label: t('quality.disposition.results.flagged'), swatch: { tone: 'amber', fill: 'soft' } },
    { label: t('quality.disposition.results.fail'), swatch: { tone: 'rose', fill: 'soft' } },
  ];
  return (
    <SectionCard
      title={t('quality.disposition.results.title')}
      headerEnd={<ChartLegend items={legend} />}
    >
      {view === null ? (
        <>
          {failed ? (
            <InlineAlert tone="error" title={t('quality.disposition.results.failed')} />
          ) : null}
          <EmptyState kind="nothing-yet" titleKey="quality.disposition.results.empty" compact />
          <p className="lq-field-hint">{t('quality.disposition.results.reason')}</p>
        </>
      ) : (
        <table className="lq-plan-table" aria-label={t('quality.disposition.results.title')}>
          <thead>
            <tr>
              {columnWords.map((word) => (
                <th key={word} scope="col">
                  {t(word)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.run.units.map((unit) => (
              <UnitRow key={unit.inspectionUnitId} unit={unit} view={view} />
            ))}
          </tbody>
        </table>
      )}
    </SectionCard>
  );
}
