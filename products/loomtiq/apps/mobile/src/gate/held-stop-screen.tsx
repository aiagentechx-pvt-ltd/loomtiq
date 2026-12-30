import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { GateStop, GateStopReason } from '@loomtiq/contracts';
import {
  FieldButton,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MessageText,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { ConfirmChange, useStepDate } from '../lookup/confirm-change';
import type { AppRoute, ScreenProps } from '../navigation/routes';
import { GateInChecks, SealDock, stopOffReason } from './gate-in-checks';
import { gateFailureKey } from './gate-failure';
import { HELD_FAILURE } from './held-list';
import { StopSheet } from './stop-sheet';
import { useGateIn, type GateArrival } from './use-gate-in';
import { heldTime, reasonWords, useHeldStop } from './use-held-stops';
import { useStopChoices } from './use-stop-choices';
import { turnHeldVehicleAway } from './use-stop-commands';

const NO_VALUE = '—';

const LET_IN_WORDS = {
  confirm: 'floor.gate.held.letIn',
  sending: 'floor.receive.off.sending',
  noBranchDate: 'floor.receive.off.noBranchDate',
} as const;

interface HeldStopProps extends ScreenProps {
  route: Extract<AppRoute, { name: 'heldStop' }>;
}

function HeldFrame({
  screen,
  dock,
  children,
}: {
  screen: HeldStopProps;
  dock?: ReactNode;
  children: ReactNode;
}) {
  const { route, device, connection, back } = screen;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  return (
    <FloorFrame
      titleKey="floor.gate.held.title"
      titleValues={{ vehicle: route.vehicle }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={dock}
    >
      {children}
    </FloorFrame>
  );
}

function StopFacts({ stop, reasons }: { stop: GateStop; reasons: readonly GateStopReason[] }) {
  const { t } = useMobileUi();
  const receipts = stop.expectedReceipts.map(
    ({ number }) => number ?? t('floor.gate.held.receiptHidden'),
  );
  return (
    <FieldCard>
      <LabelValueGrid
        items={[
          { labelKey: 'floor.gate.check.vehicle', text: stop.vehicleRef },
          { labelKey: 'floor.gate.check.driver', text: stop.driverName },
          { labelKey: 'floor.gate.held.receipts', text: receipts.join(', ') || NO_VALUE },
          { labelKey: 'floor.gate.held.time', text: heldTime(stop.heldSeconds, t) },
          { labelKey: 'floor.gate.stop.reason', text: reasonWords(stop.reasonCode, reasons) },
          { labelKey: 'floor.gate.stop.note', text: stop.note ?? NO_VALUE },
        ]}
      />
    </FieldCard>
  );
}

const arrivalOf = (stop: GateStop): GateArrival => ({
  vehicleRef: stop.vehicleRef,
  driverName: stop.driverName,
  sealRef: null,
  expectedReceiptIds: stop.expectedReceipts.map(({ id }) => id),
  gateStopId: stop.id,
});

interface HeldVehicleProps {
  screen: HeldStopProps;
  stop: GateStop;
  readAgain: () => void;
}

interface HeldDecisionProps extends HeldVehicleProps {
  keptUnder: string;
  /** Opens the sheet that asks why the vehicle is turned away. */
  askWhy: (reasons: readonly GateStopReason[]) => void;
}

/** The held vehicle's page: why it is held, and for the person who may decide, let in or turn away. */
function HeldDecision({ screen, stop, readAgain, keptUnder, askWhy }: HeldDecisionProps) {
  const { connection, backTo } = screen;
  const vehicle = stop.vehicleRef;
  const arrival = arrivalOf(stop);
  const date = useStepDate(connection);
  const choices = useStopChoices(connection);
  const gateIn = useGateIn(arrival, { keptUnder, isOpen: true, onJudged: readAgain });
  const { isSaved } = gateIn;
  useEffect(() => {
    if (isSaved) {
      backTo({ name: 'gatePasses', saved: { messageKey: 'floor.gate.held.wasLetIn', vehicle } });
    }
  }, [isSaved, backTo, vehicle]);

  const canLetIn = choices.canDecide && arrival.expectedReceiptIds.length > 0;
  const letIn = canLetIn ? (
    <>
      <GateInChecks arrival={arrival} gateIn={gateIn} />
      <ConfirmChange
        words={LET_IN_WORDS}
        confirmValues={{ vehicle }}
        connection={connection}
        date={date}
        sending={gateIn.sending || isSaved}
        resend={gateIn.resend}
        onConfirm={() => void gateIn.confirm(date.readDateNow)}
      />
    </>
  ) : (
    <FieldButton
      labelKey="floor.gate.held.letIn"
      labelValues={{ vehicle }}
      offReasonKey="floor.gate.held.letInOnWeb"
    />
  );
  return (
    <HeldFrame screen={screen} dock={canLetIn ? <SealDock gateIn={gateIn} /> : undefined}>
      {gateIn.notice !== undefined && <NoticeCard notice={gateIn.notice} />}
      <StopFacts stop={stop} reasons={choices.reasons} />
      {choices.canDecide && letIn}
      {choices.canDecide && (
        <FieldButton
          labelKey="floor.gate.held.turnAway"
          labelValues={{ vehicle }}
          onPress={() => askWhy(choices.reasons)}
          offReasonKey={stopOffReason(connection, gateIn) ?? choices.offReasonKey}
        />
      )}
      {choices.isFailed && (
        <FieldButton labelKey="floor.receive.tryAgain" onPress={choices.readAgain} />
      )}
    </HeldFrame>
  );
}

/** A vehicle that is still held, or the sheet that turns it away. */
function HeldVehicle(props: HeldVehicleProps) {
  const { screen, stop, readAgain } = props;
  const keptUnder = `${screen.person.employeeCode} ${stop.id}`;
  const turnAway = turnHeldVehicleAway(stop.id);
  // The reasons as they were when the sheet opened. A turn-away with no answer opens it by itself.
  const [sheetReasons, setSheetReasons] = useState<readonly GateStopReason[] | undefined>(() =>
    turnAway.kept.has(keptUnder) ? [] : undefined,
  );
  if (sheetReasons === undefined) {
    return <HeldDecision {...props} keptUnder={keptUnder} askWhy={setSheetReasons} />;
  }
  return (
    <StopSheet
      screen={screen}
      titleKey="floor.gate.stop.title.turnAway"
      savedKey="floor.gate.stop.turnedAway"
      vehicle={stop.vehicleRef}
      reasons={sheetReasons}
      target={turnAway}
      keptUnder={keptUnder}
      commandOf={(fields) => ({ ...fields, gateStopId: stop.id })}
      onRefused={readAgain}
      close={() => setSheetReasons(undefined)}
    />
  );
}

function HeldStop(screen: HeldStopProps) {
  const { route, connection, backTo } = screen;
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const stop = useHeldStop(route.gateStopId, round);
  if (stop.kind === 'loading') {
    return (
      <HeldFrame screen={screen}>
        <MessageText messageKey="floor.gate.held.loading" />
      </HeldFrame>
    );
  }
  if (stop.kind === 'failed') {
    return (
      <HeldFrame screen={screen}>
        <FieldCard tone="error">
          <MessageText messageKey={gateFailureKey(stop.error, HELD_FAILURE)} />
          <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />
        </FieldCard>
      </HeldFrame>
    );
  }
  if (stop.value.status !== 'held') {
    return (
      <HeldFrame screen={screen}>
        <FieldCard tone="warning">
          <MessageText messageKey="floor.gate.held.decided" />
          <FieldButton
            labelKey="floor.gate.held.toList"
            onPress={() => backTo({ name: 'gatePasses' })}
          />
        </FieldCard>
      </HeldFrame>
    );
  }
  return <HeldVehicle screen={screen} stop={stop.value} readAgain={readAgain} />;
}

/** One vehicle held at the gate. No mockup draws it: it follows the pass screen, MOB-GatePass. */
export function HeldStopScreen(screen: ScreenProps) {
  const { route } = screen;
  // The stack draws this screen for its own route only.
  if (route.name !== 'heldStop') return null;
  return <HeldStop key={route.gateStopId} {...screen} route={route} />;
}
