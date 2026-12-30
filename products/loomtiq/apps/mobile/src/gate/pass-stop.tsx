import { useCallback, useState } from 'react';
import type { GatePassRegisterRow, GateStopReason } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { ButtonRow, FieldButton } from '@loomtiq/mobile-ui';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import type { ScreenProps } from '../navigation/routes';
import { StopSheet } from './stop-sheet';
import { holdVehicle, stopOfPass, turnVehicleAway } from './use-stop-commands';
import { useStopReasons } from './use-stop-reasons';
import { useStopRights } from './use-stop-rights';

type StopKind = 'hold' | 'turnAway';

/** The sheet that is open, with the reasons as they were when it opened. */
interface OpenStop {
  kind: StopKind;
  reasons: readonly GateStopReason[];
}

/** A stop of this pass that was sent and has no answer: its sheet opens by itself. */
function unansweredStop(keptUnder: string): OpenStop | undefined {
  if (holdVehicle.kept.has(keptUnder)) return { kind: 'hold', reasons: [] };
  if (turnVehicleAway.kept.has(keptUnder)) return { kind: 'turnAway', reasons: [] };
  return undefined;
}

/** Holding or turning away the vehicle of a pass: what the person may do, why not now, and the open sheet. */
export function usePassStop(keptUnder: string, connection: Reachability) {
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const rights = useStopRights(round);
  const { reasons, isFailed, offReasonKey } = useStopReasons(round);
  const [openStop, setOpenStop] = useState(() => unansweredStop(keptUnder));
  // Rights that could not be read hide nothing: the buttons are off and say so.
  const areRightsUnread = rights.kind === 'failed';
  const isAllowed = (right: 'canHold' | 'canDecide') =>
    areRightsUnread || (rights.kind === 'ready' && rights.value[right]);
  return {
    keptUnder,
    canHold: isAllowed('canHold'),
    canTurnAway: isAllowed('canDecide'),
    isFailed: areRightsUnread || isFailed,
    offReasonKey: areRightsUnread ? 'floor.gate.stop.off.failed' : offReasonKey,
    readAgain,
    openStop,
    open: (kind: StopKind) => setOpenStop({ kind, reasons }),
    close: () => setOpenStop(undefined),
  };
}

export type PassStop = ReturnType<typeof usePassStop>;

/** Reject and Hold, for the person who may. `offReasonKey` is why the pass takes neither now. */
export function StopButtons({ stop, offReasonKey }: { stop: PassStop; offReasonKey?: MessageKey }) {
  if (!stop.canHold && !stop.canTurnAway) return null;
  const offReason = offReasonKey ?? stop.offReasonKey;
  return (
    <>
      <ButtonRow>
        {stop.canTurnAway && (
          <FieldButton
            labelKey="floor.gate.check.reject"
            onPress={() => stop.open('turnAway')}
            offReasonKey={offReason}
          />
        )}
        {stop.canHold && (
          <FieldButton
            labelKey="floor.gate.check.hold"
            onPress={() => stop.open('hold')}
            offReasonKey={offReason}
          />
        )}
      </ButtonRow>
      {stop.isFailed && <FieldButton labelKey="floor.receive.tryAgain" onPress={stop.readAgain} />}
    </>
  );
}

const sheets = {
  hold: {
    target: holdVehicle,
    titleKey: 'floor.gate.stop.title.hold',
    savedKey: 'floor.gate.stop.held',
  },
  turnAway: {
    target: turnVehicleAway,
    titleKey: 'floor.gate.stop.title.turnAway',
    savedKey: 'floor.gate.stop.turnedAway',
  },
} as const;

interface PassStopSheetProps {
  screen: ScreenProps;
  pass: GatePassRegisterRow;
  stop: PassStop;
  openStop: OpenStop;
}

/** The sheet of one pass's stop. */
export function PassStopSheet({ screen, pass, stop, openStop }: PassStopSheetProps) {
  return (
    <StopSheet
      {...sheets[openStop.kind]}
      screen={screen}
      vehicle={pass.vehicleRef}
      reasons={openStop.reasons}
      keptUnder={stop.keptUnder}
      commandOf={(fields) => stopOfPass(pass, fields)}
      close={stop.close}
    />
  );
}
