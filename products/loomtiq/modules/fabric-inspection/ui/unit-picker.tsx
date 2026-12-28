import { useState } from 'react';
import type { InspectionUnitView } from '@loomtiq/contracts';
import { Button, InlineAlert, ScanField, SectionCard, Stack } from '@loomtiq/ui/form';
import { SampleUnits, UnitStateChip, type SampleUnitsProps } from '@loomtiq/quality/ui';
import { useMessages } from '@loomtiq/ui/shell';

/** The unit whose label a scan or typed code names, or undefined. Case does not matter on a label. */
function unitWithLabel(
  units: readonly InspectionUnitView[],
  code: string,
): InspectionUnitView | undefined {
  const wanted = code.toLowerCase();
  return units.find((unit) => unit.label.toLowerCase() === wanted);
}

/** A scanned or typed code that picked no unit. */
export interface FailedScan {
  code: string;
  /** The unit is of this run, and was taken out of its sample. */
  isTakenOut: boolean;
}

/** The scan of a unit label, and the last code that picked no unit. */
export function useUnitScan(
  units: readonly InspectionUnitView[],
  onSelect: (inspectionUnitId: string) => void,
) {
  const [failedScan, setFailedScan] = useState<FailedScan | null>(null);

  function pickScanned(code: string) {
    const scanned = unitWithLabel(units, code);
    if (scanned === undefined || scanned.removal !== null) {
      setFailedScan({ code, isTakenOut: scanned !== undefined });
      return;
    }
    setFailedScan(null);
    onSelect(scanned.inspectionUnitId);
  }

  return { failedScan, pickScanned };
}

export function UnitScanField({ onScan }: { onScan: (code: string) => void }) {
  return (
    <ScanField
      labelKey="inspection.capture.scan.label"
      hintKey="inspection.capture.scan.hint"
      onScan={onScan}
      autoFocus={false}
    />
  );
}

interface FailedScanAlertProps {
  unitLabel: string;
  scan: FailedScan | null;
}

export function FailedScanAlert({ unitLabel, scan }: FailedScanAlertProps) {
  const t = useMessages();
  if (scan === null) return null;
  const words = scan.isTakenOut
    ? 'inspection.capture.scan.takenOut'
    : 'inspection.capture.scan.unknown';
  return <InlineAlert tone="warning" title={t(words, { unitLabel, code: scan.code })} />;
}

/** What a list of the run's units needs, with or without a sample. */
export type UnitListProps = Omit<SampleUnitsProps, 'children'>;

/** One button for each unit of the run with its state chip; the caller places them. */
export function UnitList({
  run,
  selectedId,
  onSelect,
}: Pick<UnitListProps, 'run' | 'selectedId' | 'onSelect'>) {
  return run.units.map((unit) => (
    <div key={unit.inspectionUnitId} className="lq-page-actions">
      <Button
        kind="tonal"
        aria-current={unit.inspectionUnitId === selectedId}
        onClick={() => onSelect(unit.inspectionUnitId)}
      >
        {unit.label}
      </Button>
      <UnitStateChip state={unit.state} />
    </div>
  ));
}

/** The units of the run with their states, the sample first, and a scan field that picks the unit whose label it reads. */
export function UnitPicker(list: UnitListProps) {
  const t = useMessages();
  const { run, onSelect } = list;
  const { unitLabel } = run.standard;
  const { failedScan, pickScanned } = useUnitScan(run.units, onSelect);
  return (
    <SectionCard
      title={t('inspection.capture.picker.title', { unitLabel: unitLabel.toLowerCase() })}
    >
      <UnitScanField onScan={pickScanned} />
      <FailedScanAlert unitLabel={unitLabel} scan={failedScan} />
      <Stack gap="small">
        <SampleUnits {...list}>
          <UnitList {...list} />
        </SampleUnits>
      </Stack>
    </SectionCard>
  );
}
