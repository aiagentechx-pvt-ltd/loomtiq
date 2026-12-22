import { useState } from 'react';
import type { InspectionUnitView } from '@loomtiq/contracts';
import { Button, InlineAlert, ScanField, SectionCard, Stack, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface UnitPickerProps {
  units: readonly InspectionUnitView[];
  selectedId: string;
  /** What one inspected unit is called, in the standard's words. */
  unitLabel: string;
  onSelect: (inspectionUnitId: string) => void;
}

/** The unit whose label a scan or typed code names, or undefined. Case does not matter on a label. */
function unitWithLabel(
  units: readonly InspectionUnitView[],
  code: string,
): InspectionUnitView | undefined {
  const wanted = code.toLowerCase();
  return units.find((unit) => unit.label.toLowerCase() === wanted);
}

function UnitState({ state }: { state: InspectionUnitView['state'] }) {
  const t = useMessages();
  return state === 'finished' ? (
    <StatusChip tone="success" shape="circle">
      {t('inspection.capture.state.finished')}
    </StatusChip>
  ) : (
    <StatusChip tone="neutral" shape="dashed">
      {t('inspection.capture.state.open')}
    </StatusChip>
  );
}

/** Every unit of the run with its state, and a scan field that picks the unit whose label it reads. */
export function UnitPicker({ units, selectedId, unitLabel, onSelect }: UnitPickerProps) {
  const t = useMessages();
  const [unknownCode, setUnknownCode] = useState<string | null>(null);

  function pickScanned(code: string) {
    const scanned = unitWithLabel(units, code);
    setUnknownCode(scanned === undefined ? code : null);
    if (scanned !== undefined) onSelect(scanned.inspectionUnitId);
  }

  return (
    <SectionCard
      title={t('inspection.capture.picker.title', { unitLabel: unitLabel.toLowerCase() })}
    >
      <ScanField
        labelKey="inspection.capture.scan.label"
        hintKey="inspection.capture.scan.hint"
        onScan={pickScanned}
        autoFocus={false}
      />
      {unknownCode === null ? null : (
        <InlineAlert
          tone="warning"
          title={t('inspection.capture.scan.unknown', { unitLabel, code: unknownCode })}
        />
      )}
      <Stack gap="small">
        {units.map((unit) => (
          <div key={unit.inspectionUnitId} className="lq-page-actions">
            <Button
              kind="tonal"
              aria-current={unit.inspectionUnitId === selectedId}
              onClick={() => onSelect(unit.inspectionUnitId)}
            >
              {unit.label}
            </Button>
            <UnitState state={unit.state} />
          </div>
        ))}
      </Stack>
    </SectionCard>
  );
}
