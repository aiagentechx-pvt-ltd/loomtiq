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
import {
  isFailedUnit,
  listedUnits,
  measureText,
  uninspectedCounts,
  unitVerdict,
  type UninspectedCounts,
} from './decision-header-facts';
import type { InspectionView, InspectionViewState } from './inspection-view';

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

const numericColumns: ReadonlySet<MessageKey> = new Set([
  'quality.disposition.results.column.quantity',
]);

/** The heading row of a table with one row per sample unit; a number column stands at the end. */
export function UnitTableHead({ columns }: { columns: readonly MessageKey[] }) {
  const t = useMessages();
  return (
    <thead>
      <tr>
        {columns.map((word) => (
          <th key={word} scope="col" className={numericColumns.has(word) ? 'lq-qty' : undefined}>
            {t(word)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

export function UnitVerdict({ unit }: { unit: InspectionUnitView }) {
  const t = useMessages();
  const verdict = unitVerdict(unit);
  if (verdict === null) {
    return (
      <StatusChip tone="neutral" shape="dashed">
        {t('quality.disposition.results.open')}
      </StatusChip>
    );
  }
  const look = verdictLook[verdict];
  return (
    <StatusChip tone={look.tone} shape={look.shape}>
      {t(look.key)}
    </StatusChip>
  );
}

function UnitRow({ unit, view }: { unit: InspectionUnitView; view: InspectionView }) {
  const measures = unit.score?.measures ?? [];
  return (
    <tr className={isFailedUnit(unit) ? 'lq-row-failed' : undefined}>
      <td>
        <strong>{unit.label}</strong>
      </td>
      <td className="lq-qty">{quantityText(unit.quantity)}</td>
      <td>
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

/** The units the table does not list: "+ 7 more inspected · 28 units not inspected". */
function UnitsFooter({ counts }: { counts: UninspectedCounts }) {
  const t = useMessages();
  const notInspectedWords =
    counts.notInspected === 1
      ? 'quality.disposition.sample.notInspected.one'
      : 'quality.disposition.sample.notInspected';
  const parts = [
    counts.moreInspected > 0
      ? t('quality.disposition.results.moreInspected', { count: counts.moreInspected })
      : '',
    counts.notInspected > 0 ? t(notInspectedWords, { count: counts.notInspected }) : '',
  ].filter((part) => part !== '');
  return parts.length === 0 ? null : <p className="lq-field-hint">{parts.join(' · ')}</p>;
}

export interface TestResultsCardProps {
  /** Without a ready inspection the card says there are no results and why, and says so first when the read failed. */
  inspection: InspectionViewState;
  /** How many handling units the lot has; the footer's "not inspected" is left out when it is not known. */
  unitCount: number | undefined;
}

/** The table of results per sample unit. */
export function TestResultsCard({ inspection, unitCount }: TestResultsCardProps) {
  const t = useMessages();
  const view = inspection.kind === 'ready' ? inspection.view : null;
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
          {inspection.kind === 'failed' ? (
            <InlineAlert tone="error" title={t('quality.disposition.results.failed')} />
          ) : null}
          <EmptyState kind="nothing-yet" titleKey="quality.disposition.results.empty" compact />
          <p className="lq-field-hint">{t('quality.disposition.results.reason')}</p>
        </>
      ) : (
        <table className="lq-plan-table" aria-label={t('quality.disposition.results.title')}>
          <UnitTableHead columns={columnWords} />
          <tbody>
            {listedUnits(view.run).map((unit) => (
              <UnitRow key={unit.inspectionUnitId} unit={unit} view={view} />
            ))}
          </tbody>
        </table>
      )}
      {view === null ? null : <UnitsFooter counts={uninspectedCounts(view.run, unitCount)} />}
    </SectionCard>
  );
}
