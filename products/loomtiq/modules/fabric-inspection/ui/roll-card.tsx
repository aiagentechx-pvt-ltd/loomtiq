import type { CSSProperties } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import { SampleUnits } from '@loomtiq/quality/ui';
import { SectionCard, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MeasurementFields } from './measurements-card';
import {
  FailedScanAlert,
  UnitList,
  UnitScanField,
  useUnitScan,
  type UnitListProps,
} from './unit-picker';
import type { Reading } from './use-inspection-run';

const SCAN_WIDTH = 260;
const FIELD_MIN_WIDTH = 200;
const FIELD_GAP = 12;

const scanStyle: CSSProperties = { width: SCAN_WIDTH };

const readingsStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fit, minmax(${String(FIELD_MIN_WIDTH)}px, 1fr))`,
  gap: FIELD_GAP,
};

const stripStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: FIELD_GAP,
};

export interface RollCardProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  standard: InspectionStandard | null;
  canRecord: boolean;
  onRecord: (reading: Reading) => Promise<boolean>;
  onSelect: (inspectionUnitId: string) => void;
  takeOut: UnitListProps['takeOut'];
}

/** The picked unit: its readings, the scan box for the next unit and the run's units as a strip. */
export function RollCard({
  run,
  unit,
  index,
  standard,
  canRecord,
  onRecord,
  onSelect,
  takeOut,
}: RollCardProps) {
  const t = useMessages();
  const { unitLabel } = run.standard;
  const { failedScan, pickScanned } = useUnitScan(run.units, onSelect);
  const list: UnitListProps = { run, selectedId: unit.inspectionUnitId, onSelect, takeOut };
  return (
    <SectionCard
      title={t('inspection.capture.unit.heading', {
        unitLabel,
        label: unit.label,
        position: index + 1,
        total: run.units.length,
      })}
      headerEnd={
        <div style={scanStyle}>
          <UnitScanField onScan={pickScanned} />
        </div>
      }
    >
      <Stack gap="small">
        <FailedScanAlert unitLabel={unitLabel} scan={failedScan} />
        <div key={unit.inspectionUnitId} style={readingsStyle}>
          <MeasurementFields
            unit={unit}
            characteristics={standard?.characteristics ?? []}
            canRecord={canRecord}
            onRecord={onRecord}
          />
        </div>
        <SampleUnits {...list}>
          <div style={stripStyle}>
            <UnitList {...list} />
          </div>
        </SampleUnits>
      </Stack>
    </SectionCard>
  );
}
