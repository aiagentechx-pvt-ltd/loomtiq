import { useState, type CSSProperties, type ReactNode } from 'react';
import type { InspectionRun, InspectionUnitView } from '@loomtiq/contracts';
import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { SampleChip } from './sample-chip';
import { roundLine, sampleProgressLine, sampleSummaryLine } from './sample-summary';
import { TakeOutUnitButton, type TakeOutUnitButtonProps } from './take-out-unit-dialog';
import { UnitStateChip } from './unit-state-chip';

const ROW_GAP = 8;

/** The chips keep their height beside a button, and go to the next line where the picker is narrow. */
const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: ROW_GAP,
};

const isInSample = (unit: InspectionUnitView) => unit.sampleOrigin !== null;

/** In a further round, a unit that an earlier one judged is not inspected again. */
const isJudgedEarlier = (unit: InspectionUnitView) => unit.earlierResult !== null;

/** The units to work on: those of the sample, or every unit of an inspection without one. */
export function unitsToInspect({
  sample,
  units,
}: Pick<InspectionRun, 'sample' | 'units'>): InspectionUnitView[] {
  const open = units.filter((unit) => !isJudgedEarlier(unit));
  return sample === null || sample.skipped ? open : open.filter(isInSample);
}

/** The chosen unit, or the first to work on when none is chosen or the chosen one was taken out. */
export function shownUnit(
  run: InspectionRun,
  selectedId: string | null,
): InspectionUnitView | undefined {
  const selectable = run.units.filter((unit) => unit.removal === null && !isJudgedEarlier(unit));
  return (
    selectable.find((unit) => unit.inspectionUnitId === selectedId) ??
    unitsToInspect(run)[0] ??
    selectable[0]
  );
}

export interface SampleUnitsProps {
  run: InspectionRun;
  selectedId: string;
  /** A command is running: its answer belongs to the unit on screen. */
  isLocked?: boolean;
  onSelect: (inspectionUnitId: string) => void;
  /** Null when the user may not take a unit out. */
  takeOut: Pick<TakeOutUnitButtonProps, 'api' | 'reasons' | 'refresh'> | null;
  /** The list of an inspection without a sample. */
  children: ReactNode;
}

type SampleUnitRowProps = Omit<SampleUnitsProps, 'children'> & { unit: InspectionUnitView };

/** One unit with its state and where it came from. One that was taken out is struck through and cannot be chosen. */
function SampleUnitRow({
  run,
  unit,
  selectedId,
  isLocked = false,
  onSelect,
  takeOut,
}: SampleUnitRowProps) {
  const { inspectionUnitId, label, state, removal } = unit;
  if (removal !== null) {
    return (
      <div style={rowStyle}>
        <s>{label}</s>
        <SampleChip run={run} unit={unit} />
      </div>
    );
  }
  const isSelected = inspectionUnitId === selectedId;
  return (
    <div style={rowStyle}>
      <Button
        kind={isSelected ? 'tonal' : undefined}
        aria-current={isSelected}
        disabled={isLocked}
        onClick={() => onSelect(inspectionUnitId)}
      >
        {label}
      </Button>
      <UnitStateChip state={state} />
      <SampleChip run={run} unit={unit} />
      {isSelected && takeOut !== null ? (
        <TakeOutUnitButton {...takeOut} run={run} unit={unit} disabled={isLocked} />
      ) : null}
    </div>
  );
}

/** In a further round: how many units it was asked for, and those that an earlier round judged. */
function RoundLines({ run }: Pick<SampleUnitsProps, 'run'>) {
  const t = useMessages();
  const asked = roundLine(run, t);
  if (asked === null) return null;
  const labels = run.units.filter(isJudgedEarlier).map((unit) => unit.label);
  return (
    <>
      <p>{asked}</p>
      <p>{t('quality.sample.judgedEarlier', { labels: labels.join(', ') })}</p>
    </>
  );
}

/**
 * The units of an inspection with a sample: the sample and its progress first, and the other units
 * behind a button, except the chosen one. Without a sample it shows its children.
 */
export function SampleUnits({ children, ...row }: SampleUnitsProps) {
  const t = useMessages();
  const { run, selectedId } = row;
  const { sample, standard, units } = run;
  const [areOthersOpen, setAreOthersOpen] = useState(false);
  const roundLines = <RoundLines run={run} />;
  if (sample === null) {
    return (
      <>
        {roundLines}
        {children}
      </>
    );
  }
  const summary = <p>{sampleSummaryLine(sample, standard, t)}</p>;
  if (sample.skipped) {
    return (
      <>
        {summary}
        {roundLines}
        {children}
      </>
    );
  }
  const isListedFirst = (unit: InspectionUnitView) => isInSample(unit) || unit.removal !== null;
  const others = units.filter((unit) => !isListedFirst(unit) && !isJudgedEarlier(unit));
  const shownOthers = areOthersOpen
    ? others
    : others.filter((unit) => unit.inspectionUnitId === selectedId);
  const rowsOf = (listed: readonly InspectionUnitView[]) =>
    listed.map((unit) => <SampleUnitRow key={unit.inspectionUnitId} {...row} unit={unit} />);
  return (
    <>
      {summary}
      {roundLines}
      <p>{sampleProgressLine(sample, t)}</p>
      {rowsOf(units.filter(isListedFirst))}
      {others.length === 0 ? null : (
        <div>
          <Button kind="link" onClick={() => setAreOthersOpen(!areOthersOpen)}>
            {t(areOthersOpen ? 'quality.sample.others.hide' : 'quality.sample.others.show', {
              count: others.length,
            })}
          </Button>
        </div>
      )}
      {rowsOf(shownOthers)}
    </>
  );
}
