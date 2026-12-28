import type { ReactNode } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import { MainAside, Stack } from '@loomtiq/ui/form';
import { RollCard, type RollCardProps } from './roll-card';
import { TabletLayout, UnitChips } from './tablet-layout';

interface WorkLayoutProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  standard: InspectionStandard | null;
  readings: Pick<RollCardProps, 'canRecord' | 'onRecord' | 'onSelect' | 'takeOut'>;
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
          <RollCard run={run} unit={unit} index={index} standard={standard} {...readings} />
          {defects}
        </Stack>
      }
      aside={aside}
    />
  );
}
