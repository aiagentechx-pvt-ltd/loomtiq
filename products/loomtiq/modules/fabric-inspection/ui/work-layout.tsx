import type { ReactNode } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import { MainAside, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MeasurementsCard } from './measurements-card';
import { TabletLayout, UnitChips } from './tablet-layout';
import { UnitPicker } from './unit-picker';
import type { Reading } from './use-inspection-run';

interface ReadingsPanelProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  standard: InspectionStandard | null;
  canRecord: boolean;
  onRecord: (reading: Reading) => Promise<boolean>;
  onSelect: (inspectionUnitId: string) => void;
}

/** Pick a unit, and record its readings. */
function ReadingsPanel({
  run,
  unit,
  index,
  standard,
  canRecord,
  onRecord,
  onSelect,
}: ReadingsPanelProps) {
  const t = useMessages();
  const { unitLabel } = run.standard;
  return (
    <>
      <UnitPicker
        units={run.units}
        selectedId={unit.inspectionUnitId}
        unitLabel={unitLabel}
        onSelect={onSelect}
      />
      <MeasurementsCard
        key={unit.inspectionUnitId}
        unit={unit}
        heading={t('inspection.capture.unit.heading', {
          unitLabel,
          label: unit.label,
          position: index + 1,
          total: run.units.length,
        })}
        characteristics={standard?.characteristics ?? []}
        canRecord={canRecord}
        onRecord={onRecord}
      />
    </>
  );
}

interface WorkLayoutProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  standard: InspectionStandard | null;
  readings: Pick<ReadingsPanelProps, 'canRecord' | 'onRecord' | 'onSelect'>;
  touch: boolean;
  alert: ReactNode;
  defects: ReactNode;
  aside: ReactNode;
}

/** The unit's panels placed: on a tablet under a dark bar that holds the unit and readings, otherwise in a main column and an aside. */
export function WorkLayout({
  run,
  unit,
  index,
  standard,
  readings,
  touch,
  alert,
  defects,
  aside,
}: WorkLayoutProps) {
  if (touch) {
    return (
      <TabletLayout
        run={run}
        index={index}
        chips={
          <UnitChips
            run={run}
            unit={unit}
            index={index}
            characteristics={standard?.characteristics ?? []}
            {...readings}
          />
        }
        main={
          <>
            {alert}
            {defects}
          </>
        }
        aside={aside}
      />
    );
  }
  return (
    <MainAside
      main={
        <Stack>
          {alert}
          <ReadingsPanel run={run} unit={unit} index={index} standard={standard} {...readings} />
          {defects}
        </Stack>
      }
      aside={aside}
    />
  );
}
