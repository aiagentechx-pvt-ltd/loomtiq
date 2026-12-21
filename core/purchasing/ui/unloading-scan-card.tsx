import { useState } from 'react';
import {
  ChipTabs,
  DisabledReason,
  ScanField,
  ScanResult,
  SectionCard,
  type ScanResultTone,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ReceivedPackageRow } from './package-weight-row';
import { weighedCount, weighingResultWord } from './receiving-weighing';
import { UnloadingTimerView } from './unloading-timer';
import type { PackageScan } from './use-package-scan';
import type { ReceivedPackagesView } from './use-received-packages';
import type { UnloadingTimer } from './use-unloading-timer';
import type { WeighPackage } from './use-weigh-package';
import { WaitingPanel, type WaitingFigures } from './waiting-panel';

export interface UnloadingScanCardProps {
  timer: UnloadingTimer;
  waiting: WaitingFigures;
  packages: ReceivedPackagesView;
  /** The vehicle named on the expected receipt; null when none was given. */
  vehicleRef: string | null;
  /** Null until the first save or Start unloading creates the draft. */
  goodsReceiptId: string | null;
  /** A confirmed receipt keeps the worked time but takes no more scans. */
  confirmed: boolean;
}

type LastAction = 'scan' | 'weighed';

const noRows: readonly ReceivedPackageRow[] = [];

/** Which of the scan and the weighing happened last, so the strip shows the newer one. */
function useLastAction(scan: PackageScan, weighing: WeighPackage): LastAction | null {
  const [last, setLast] = useState<LastAction | null>(null);
  const [seenOutcome, setSeenOutcome] = useState(scan.outcome);
  const [seenWeighing, setSeenWeighing] = useState(weighing.last);
  if (seenOutcome !== scan.outcome) {
    setSeenOutcome(scan.outcome);
    setLast('scan');
  }
  if (seenWeighing !== weighing.last) {
    setSeenWeighing(weighing.last);
    setLast('weighed');
  }
  return last;
}

function VehicleTabs(props: { vehicleRef: string | null; rows: readonly ReceivedPackageRow[] }) {
  const t = useMessages();
  const { weighed, total } = weighedCount(props.rows);
  return (
    <div className="lq-heading-row">
      <ChipTabs
        aria-label={t('purchasing.unloading.vehicles')}
        active="vehicle"
        onChange={() => undefined}
        items={[
          {
            key: 'vehicle',
            label: t('purchasing.unloading.vehicleTab', {
              vehicle: props.vehicleRef ?? t('purchasing.unloading.vehicleNone'),
              weighed,
              total,
            }),
          },
        ]}
      />
      <DisabledReason reason={t('purchasing.unloading.secondVehicle.reason')}>
        {t('purchasing.unloading.secondVehicle')}
      </DisabledReason>
    </div>
  );
}

function WeighedStrip(props: { last: NonNullable<WeighPackage['last']> }) {
  const t = useMessages();
  const { last } = props;
  // ScanResult has no neutral tone: a weighing with nothing declared to check against is not a warning.
  const tone: ScanResultTone = last.result === 'over' || last.result === 'under' ? 'warning' : 'ok';
  return (
    <ScanResult
      tone={tone}
      word={weighingResultWord(last.result, t)}
      detail={t('purchasing.packages.scan.weighed', { code: last.packageCode })}
    />
  );
}

function ScannedStrip({ outcome }: { outcome: NonNullable<PackageScan['outcome']> }) {
  const t = useMessages();
  if (outcome.kind === 'unknown') {
    return (
      <ScanResult
        tone="warning"
        word={t('purchasing.packages.scan.unknownWord')}
        detail={t('purchasing.packages.scan.unknown', { code: outcome.code })}
      />
    );
  }
  return (
    <ScanResult
      tone="ok"
      word={t('purchasing.packages.scan.foundWord')}
      detail={t('purchasing.packages.scan.found', {
        code: outcome.row.packageCode,
        label: outcome.row.label,
      })}
    />
  );
}

/** How many package names the note gives before it counts the rest. */
const NAMES_SHOWN = 3;

/** Says before the first scan which packages are counted, not scanned onto pallets. */
function NotKeptInUnitsNote({ rows }: { rows: readonly ReceivedPackageRow[] }) {
  const t = useMessages();
  const names = rows
    .filter((row) => !row.keptInUnits)
    .map((row) => (row.label.trim() === '' ? row.packageCode : row.label));
  if (names.length === 0) {
    return null;
  }
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  const rest = names.length - NAMES_SHOWN;
  const list =
    rest > 0 ? `${shown} ${t('purchasing.unloading.notKeptMore', { count: rest })}` : shown;
  return (
    <p role="status" className="lq-section-note">
      {t('purchasing.unloading.notKeptInUnits', { names: list })}
    </p>
  );
}

function ScanStrip(props: { packages: ReceivedPackagesView }) {
  const { scan, weighing } = props.packages;
  const lastAction = useLastAction(scan, weighing);
  if (lastAction === 'weighed' && weighing.last !== null) {
    return <WeighedStrip last={weighing.last} />;
  }
  return scan.outcome === null ? null : <ScannedStrip outcome={scan.outcome} />;
}

/**
 * The unloading card: the vehicle tab, the timer row, the scan box and the strip that says what
 * the last scan or weighing found. The scan box stays off until a draft exists and its packages
 * have loaded, so a scan never misses a package that is still on its way.
 */
export function UnloadingScanCard(props: UnloadingScanCardProps) {
  const t = useMessages();
  const { packages } = props;
  const rows = packages.state.kind === 'ready' ? packages.state.packages.rows : noRows;
  return (
    <SectionCard title={t('purchasing.unloading.title')}>
      <UnloadingTimerView
        timer={props.timer}
        confirmed={props.confirmed}
        leading={<VehicleTabs vehicleRef={props.vehicleRef} rows={rows} />}
      />
      <WaitingPanel figures={props.waiting} />
      <div ref={packages.scanRegion}>
        <ScanField
          labelKey="purchasing.packages.scan.label"
          hintKey="purchasing.packages.scan.hint"
          disabled={
            props.goodsReceiptId === null || props.confirmed || packages.state.kind !== 'ready'
          }
          autoFocus={false}
          onScan={packages.scan.scan}
        />
      </div>
      {!props.confirmed && <NotKeptInUnitsNote rows={rows} />}
      <ScanStrip packages={packages} />
    </SectionCard>
  );
}
