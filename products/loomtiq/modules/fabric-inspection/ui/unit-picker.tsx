import { useState } from 'react';
import type { InspectionUnitView } from '@loomtiq/contracts';
import { Button, InlineAlert, ScanField, SectionCard, Stack } from '@loomtiq/ui/form';
import {
  SampleUnits,
  UnitStateChip,
  unitsToInspect,
  type SampleUnitsProps,
} from '@loomtiq/quality/ui';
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
  reason: 'unknown' | 'takenOut' | 'judgedEarlier';
}

/** Why a scanned unit cannot be picked, or null when it can. */
function scanRefusal(scanned: InspectionUnitView | undefined): FailedScan['reason'] | null {
  if (scanned === undefined) return 'unknown';
  if (scanned.removal !== null) return 'takenOut';
  return scanned.earlierResult === null ? null : 'judgedEarlier';
}

/** The scan of a unit label, and the last code that picked no unit. */
export function useUnitScan(
  units: readonly InspectionUnitView[],
  onSelect: (inspectionUnitId: string) => void,
) {
  const [failedScan, setFailedScan] = useState<FailedScan | null>(null);

  function pickScanned(code: string) {
    const scanned = unitWithLabel(units, code);
    const reason = scanRefusal(scanned);
    setFailedScan(reason === null ? null : { code, reason });
    if (scanned !== undefined && reason === null) onSelect(scanned.inspectionUnitId);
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
  const { code, reason } = scan;
  return (
    <InlineAlert
      tone="warning"
      title={t(`inspection.capture.scan.${reason}`, { unitLabel, code })}
    />
  );
}

/** What a list of the run's units needs, with or without a sample. */
export type UnitListProps = Omit<SampleUnitsProps, 'children'>;

/** One button for each unit to inspect with its state chip; the caller places them. */
export function UnitList({
  run,
  selectedId,
  onSelect,
}: Pick<UnitListProps, 'run' | 'selectedId' | 'onSelect'>) {
  return unitsToInspect(run).map((unit) => (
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
