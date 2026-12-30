import { useCallback, useState } from 'react';
import { workingContextSchema, type GatePassRegisterRow } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  FieldButton,
  FieldCard,
  FloorFrame,
  MessageText,
  StatusTag,
  TabRow,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { wordsNotice } from '../commands/send-failure';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { useStepDate } from '../lookup/confirm-change';
import { useRead } from '../lookup/use-read';
import type { ScreenProps } from '../navigation/routes';
import { AUTH_CONTEXT_PATH } from '../putaway/putaway-queue';
import { FieldScanDock } from '../scan/scan-handling';
import { gateFailureKey } from './gate-failure';
import { GateInCard } from './gate-in-card';
import { PackingListCard } from './packing-list-card';
import { FactsCard, HistoryCard } from './pass-facts';
import { passTag } from './pass-words';
import { useGateIn } from './use-gate-in';
import { usePassRow, usePassSheet } from './use-pass-details';
import type { GatePassRoute } from './use-pass-scan';

const titleKeys = {
  inbound: 'floor.gate.check.title.in',
  outbound: 'floor.gate.check.title.out',
} as const satisfies Record<GatePassRoute['direction'], MessageKey>;

const views = ['checks', 'packingList', 'history'] as const;
type View = (typeof views)[number];
const viewLabels = {
  checks: 'floor.gate.check.checks',
  packingList: 'floor.gate.check.packingList',
  history: 'floor.gate.check.history',
} as const satisfies Record<View, MessageKey>;

interface PassScreenProps extends ScreenProps {
  route: GatePassRoute;
}

interface OpenPassProps {
  screen: PassScreenProps;
  row: GatePassRegisterRow;
  /** Counts the reads, for what is read together with the pass. */
  round: number;
  readAgain: () => void;
}

/** The page every state of a pass is drawn in. */
function PassFrame({
  screen: { route, device, connection, back },
  dock,
  children,
}: Pick<OpenPassProps, 'screen'> &
  Pick<React.ComponentProps<typeof FloorFrame>, 'dock' | 'children'>) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  return (
    <FloorFrame
      titleKey={titleKeys[route.direction]}
      titleValues={{ number: route.number }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={dock}
    >
      {children}
    </FloorFrame>
  );
}

/** A pass the register gave: its state, and one of the mockup's three views. */
function OpenPass({ screen, row, round, readAgain }: OpenPassProps) {
  const { route, connection, person } = screen;
  const [view, setView] = useState<View>('checks');
  const sheet = usePassSheet(route, round);
  const context = useRead(AUTH_CONTEXT_PATH, round, workingContextSchema);
  const timeZone = context.kind === 'ready' ? context.value.timeZone : undefined;
  const date = useStepDate(connection);
  const gateIn = useGateIn(row, person.employeeCode, readAgain);
  const [lastCode, setLastCode] = useState<string>();
  const canComeIn = row.direction === 'inbound' && row.state === 'issued';
  const scanSeal = (code: string) => {
    setLastCode(code);
    setView('checks');
    gateIn.scanSeal(code);
  };
  return (
    <PassFrame
      screen={screen}
      dock={
        canComeIn ? (
          <FieldScanDock
            onScan={scanSeal}
            lastCode={lastCode}
            placeholderKey="floor.gate.check.scanSeal"
            onCameraRefused={() => gateIn.setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
          />
        ) : undefined
      }
    >
      <StatusTag {...passTag(row, new Date(), timeZone)} />
      {gateIn.notice !== undefined && <NoticeCard notice={gateIn.notice} />}
      <TabRow
        tabs={views.map((key) => ({ key, labelKey: viewLabels[key] }))}
        selectedKey={view}
        onSelect={setView}
      />
      {view === 'checks' && (
        <>
          <FactsCard row={row} packed={sheet.kind === 'ready' ? sheet.value : undefined} />
          {canComeIn && (
            <GateInCard pass={row} gateIn={gateIn} date={date} connection={connection} />
          )}
        </>
      )}
      {view === 'packingList' && <PackingListCard sheet={sheet} />}
      {view === 'history' && <HistoryCard row={row} timeZone={timeZone} />}
    </PassFrame>
  );
}

function PassCheck(screen: PassScreenProps) {
  const { route, connection } = screen;
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const pass = usePassRow(route, round);
  if (pass.kind === 'ready' && pass.value !== undefined) {
    return <OpenPass screen={screen} row={pass.value} round={round} readAgain={readAgain} />;
  }
  if (pass.kind === 'loading') {
    return (
      <PassFrame screen={screen}>
        <MessageText messageKey="floor.gate.list.loading" />
      </PassFrame>
    );
  }
  return (
    <PassFrame screen={screen}>
      <FieldCard tone="error">
        <MessageText
          messageKey={
            pass.kind === 'failed'
              ? gateFailureKey(pass.error, 'floor.gate.list.forbidden')
              : 'floor.gate.check.gone'
          }
        />
        <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />
      </FieldCard>
    </PassFrame>
  );
}

/** One gate pass, laid out as MOB-GatePass: what stands on it, the guard's checks, and the gate-in. */
export function PassCheckScreen(screen: ScreenProps) {
  const { route } = screen;
  // The stack draws this screen for its own route only.
  if (route.name !== 'gatePass') return null;
  return <PassCheck key={route.documentId} {...screen} route={route} />;
}
