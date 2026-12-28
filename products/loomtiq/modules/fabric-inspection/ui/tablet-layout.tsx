import { useState, type CSSProperties, type ReactNode } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import { Button, FormDialog, quantityText, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MeasurementsCard } from './measurements-card';
import { UnitPicker, type UnitListProps } from './unit-picker';
import type { Reading } from './use-inspection-run';

const BAR_GAP = 16;
const PAGE_GAP = 16;
const PAGE_PADDING = 12;
const MAIN_SHARE = 2;
const ASIDE_SHARE = 1;

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: BAR_GAP,
  padding: '10px 24px',
  background: 'var(--lq-chrome-bg)',
  color: 'var(--lq-chrome-text-active)',
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: 'var(--lq-page-title-size)',
  fontWeight: 'var(--lq-font-weight-heading)',
  lineHeight: 1.2,
};

const subtitleStyle: CSSProperties = { margin: 0, color: 'var(--lq-chrome-text)' };

const chipsStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 };

const pageStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `${String(MAIN_SHARE)}fr ${String(ASIDE_SHARE)}fr`,
  gap: PAGE_GAP,
  alignItems: 'start',
  padding: PAGE_PADDING,
};

interface TabletLayoutProps {
  run: InspectionRun;
  index: number;
  /** The chips in the bar: the unit and its readings. */
  chips: ReactNode;
  main: ReactNode;
  aside: ReactNode;
}

/** The tablet page: a dark bar that names the standard and the unit, then two columns. */
export function TabletLayout({ run, index, chips, main, aside }: TabletLayoutProps) {
  const t = useMessages();
  const { standard, units } = run;
  return (
    <div>
      <header style={barStyle}>
        <div style={{ flex: 1 }}>
          <h1 style={titleStyle}>
            {t('inspection.capture.tablet.title', {
              standard: standard.label,
              unitLabel: standard.unitLabel,
              label: units[index]?.label ?? '',
              position: index + 1,
              total: units.length,
            })}
          </h1>
          <p style={subtitleStyle}>
            {t('inspection.capture.tablet.subtitle', {
              standard: standard.label,
              version: standard.version,
            })}
          </p>
        </div>
        <div style={chipsStyle}>{chips}</div>
      </header>
      <div style={pageStyle}>
        <Stack gap="small">{main}</Stack>
        <Stack gap="small">{aside}</Stack>
      </div>
    </div>
  );
}

type Characteristic = InspectionStandard['characteristics'][number];

interface UnitChipsProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  characteristics: readonly Characteristic[];
  canRecord: boolean;
  onRecord: (reading: Reading) => Promise<boolean>;
  onSelect: (inspectionUnitId: string) => void;
  takeOut: UnitListProps['takeOut'];
}

/** What has been measured on the unit, or that nothing has. */
function readingText(unit: InspectionUnitView, characteristic: Characteristic, none: string) {
  const line = unit.measurements.find((entry) => entry.characteristicCode === characteristic.code);
  return line === undefined ? none : quantityText(line.value);
}

/** One chip to pick another unit and one for each reading; each opens a small editor over the screen. */
export function UnitChips({
  run,
  unit,
  index,
  characteristics,
  canRecord,
  onRecord,
  onSelect,
  takeOut,
}: UnitChipsProps) {
  const t = useMessages();
  const [editing, setEditing] = useState<'unit' | 'readings' | null>(null);
  const { unitLabel } = run.standard;
  const close = () => setEditing(null);
  const pickerTitle = t('inspection.capture.picker.title', { unitLabel: unitLabel.toLowerCase() });
  const unitHeading = t('inspection.capture.unit.heading', {
    unitLabel,
    label: unit.label,
    position: index + 1,
    total: run.units.length,
  });
  return (
    <>
      <Button onClick={() => setEditing('unit')}>{pickerTitle}</Button>
      {characteristics.map((characteristic) => (
        <Button key={characteristic.code} onClick={() => setEditing('readings')}>
          {t('inspection.capture.tablet.reading', {
            label: characteristic.label,
            value: readingText(unit, characteristic, t('inspection.capture.tablet.notMeasured')),
          })}
        </Button>
      ))}
      <FormDialog open={editing === 'unit'} title={pickerTitle} onCancel={close}>
        <UnitPicker
          run={run}
          selectedId={unit.inspectionUnitId}
          takeOut={takeOut}
          onSelect={(inspectionUnitId) => {
            onSelect(inspectionUnitId);
            close();
          }}
        />
      </FormDialog>
      <FormDialog open={editing === 'readings'} title={unitHeading} onCancel={close}>
        <MeasurementsCard
          key={unit.inspectionUnitId}
          unit={unit}
          heading={unitHeading}
          characteristics={characteristics}
          canRecord={canRecord}
          onRecord={onRecord}
        />
      </FormDialog>
    </>
  );
}
