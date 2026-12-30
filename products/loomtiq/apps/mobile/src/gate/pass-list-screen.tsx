import { useState } from 'react';
import type { GatePassRegisterRow, GateStops } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  FieldButton,
  FieldCard,
  FloorFrame,
  MessageText,
  PickRow,
  TabRow,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import type { ReadResult } from '../lookup/use-read';
import type { ScreenProps } from '../navigation/routes';
import { FieldScanDock } from '../scan/scan-handling';
import { REGISTER_FAILURE, gateFailureKey } from './gate-failure';
import { HeldList } from './held-list';
import { passTag } from './pass-words';
import { useHeldStops } from './use-held-stops';
import { passTabs, passesByTab, usePassList, type PassTab } from './use-pass-list';
import { passRoute, usePassScan, type PassScanOutcome } from './use-pass-scan';

const NO_COUNT = '—';

const tabLabels = {
  inbound: 'floor.gate.list.tab.inbound',
  outbound: 'floor.gate.list.tab.outbound',
  doneToday: 'floor.gate.list.tab.doneToday',
} as const satisfies Record<PassTab, MessageKey>;

interface PassRowProps {
  row: GatePassRegisterRow;
  timeZone: string | null | undefined;
  open: ScreenProps['push'];
}

function PassRow({ row, timeZone, open }: PassRowProps) {
  const { t } = useMobileUi();
  const notes = [
    row.document.number,
    row.paperRef,
    row.sealRef === null ? null : t('floor.gate.list.seal', { seal: row.sealRef }),
  ].filter((note) => note !== null);
  return (
    <PickRow
      text={row.number}
      supportText={`${row.vehicleRef} · ${row.partyName}`}
      noteText={notes.length === 0 ? undefined : notes.join(' · ')}
      tag={passTag(row, new Date(), timeZone)}
      onPress={() => open(passRoute(row))}
    />
  );
}

/** Why the last scan opened nothing, or the passes it named to pick one from. */
function ScanOutcomeCard({
  outcome,
  open,
}: {
  outcome: PassScanOutcome;
  open: ScreenProps['push'];
}) {
  if (outcome.kind === 'notice') return <NoticeCard notice={outcome.notice} />;
  return (
    <FieldCard tone="warning">
      <MessageText messageKey="floor.gate.list.severalMatches" />
      {outcome.routes.map((route) => (
        <PickRow key={route.documentId} text={route.number} onPress={() => open(route)} />
      ))}
    </FieldCard>
  );
}

interface PassRowsProps extends Pick<PassRowProps, 'timeZone' | 'open'> {
  passes: ReadResult<unknown>;
  /** The passes of the open tab, once they were read. */
  rows: readonly GatePassRegisterRow[] | undefined;
  hasOlder: boolean;
}

/** The passes of one tab, or why there are none. */
function PassRows({ passes, rows, hasOlder, timeZone, open }: PassRowsProps) {
  return (
    <>
      {passes.kind === 'loading' && <MessageText messageKey="floor.gate.list.loading" />}
      {passes.kind === 'failed' && (
        <FieldCard tone="error">
          <MessageText messageKey={gateFailureKey(passes.error, REGISTER_FAILURE)} />
        </FieldCard>
      )}
      {rows?.length === 0 && <MessageText messageKey="floor.gate.list.empty" />}
      {rows?.map((row) => (
        <PassRow key={row.gatePassId} row={row} timeZone={timeZone} open={open} />
      ))}
      {hasOlder && <MessageText messageKey="floor.gate.list.older" variant="support" />}
    </>
  );
}

type ListTab = PassTab | 'held';

/** The Held tab with its count, for a person who may see held vehicles. */
function heldTab(stops: ReadResult<GateStops> | undefined) {
  if (stops === undefined) return [];
  const count = stops.kind === 'ready' ? String(stops.value.total) : NO_COUNT;
  return [{ key: 'held', labelKey: 'floor.gate.held.tab', labelValues: { count } } as const];
}

function PassTabs({ connection, push }: Pick<ScreenProps, 'connection' | 'push'>) {
  const [tab, setTab] = useState<ListTab>('inbound');
  const { passes, timeZone, round, readAgain } = usePassList(connection);
  const heldStops = useHeldStops(round);
  const listed = passes.kind === 'ready' ? passes.value : undefined;
  const hasOlder = listed !== undefined && listed.nextPageToken !== null;
  const byTab = listed && passesByTab(listed.rows, new Date(), timeZone);
  const countText = (key: PassTab) =>
    byTab === undefined ? NO_COUNT : `${byTab[key].length}${hasOlder ? '+' : ''}`;
  const tabs = passTabs.map((key) => ({
    key,
    labelKey: tabLabels[key],
    labelValues: { count: countText(key) },
  }));
  return (
    <>
      <TabRow<ListTab>
        tabs={[...tabs, ...heldTab(heldStops)]}
        selectedKey={tab}
        onSelect={setTab}
      />
      {tab === 'held' ? (
        heldStops && <HeldList stops={heldStops} round={round} open={push} />
      ) : (
        <PassRows
          passes={passes}
          rows={byTab?.[tab]}
          hasOlder={hasOlder}
          timeZone={timeZone}
          open={push}
        />
      )}
      <FieldButton labelKey="floor.receive.refresh" onPress={readAgain} />
    </>
  );
}

/** The gate passes of the branch, laid out as MOB-GatePassList: by tab, and opened by a tap or a scan. */
export function PassListScreen({ route, device, connection, push, back }: ScreenProps) {
  const { t } = useMobileUi();
  const saved = route.name === 'gatePasses' ? route.saved : undefined;
  // The strip's clock draws the screen again each minute, so the waiting times keep up.
  const time = useMinuteClock();
  const { lastCode, outcome, handleScan, noticeCameraRefused } = usePassScan(connection, push);
  return (
    <FloorFrame
      titleKey="floor.gate.list.title"
      subtitleKey="floor.home.subtitle"
      subtitleValues={{ gate: device.deviceGateName }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.gate.list.scanHint"
          onCameraRefused={noticeCameraRefused}
        />
      }
    >
      {saved !== undefined && outcome === undefined && (
        <FieldCard tone="ok">
          <MessageText messageKey={saved.messageKey} values={{ vehicle: saved.vehicle }} />
        </FieldCard>
      )}
      {outcome !== undefined && <ScanOutcomeCard outcome={outcome} open={push} />}
      <PassTabs connection={connection} push={push} />
    </FloorFrame>
  );
}
