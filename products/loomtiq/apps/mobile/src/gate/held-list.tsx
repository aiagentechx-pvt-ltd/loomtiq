import type { GateStop, GateStopReason, GateStops } from '@loomtiq/contracts';
import { FieldCard, MessageText, PickRow, useMobileUi } from '@loomtiq/mobile-ui';
import type { ReadResult } from '../lookup/use-read';
import type { ScreenProps } from '../navigation/routes';
import { gateFailureKey } from './gate-failure';
import { heldTime, reasonWords } from './use-held-stops';
import { useStopReasons } from './use-stop-reasons';

export const HELD_FAILURE = {
  forbidden: 'floor.gate.held.forbidden',
  failed: 'floor.gate.held.failed',
} as const;

interface HeldRowProps {
  stop: GateStop;
  reasons: readonly GateStopReason[];
  open: ScreenProps['push'];
}

function HeldRow({ stop, reasons, open }: HeldRowProps) {
  const { t } = useMobileUi();
  const { id, vehicleRef, expectedReceipts, reasonCode, heldSeconds } = stop;
  const receipts = expectedReceipts.map(
    ({ number }) => number ?? t('floor.gate.held.receiptHidden'),
  );
  return (
    <PickRow
      text={t('floor.gate.held.row', { vehicle: vehicleRef, time: heldTime(heldSeconds, t) })}
      supportText={reasonWords(reasonCode, reasons)}
      noteText={receipts.length === 0 ? undefined : receipts.join(' · ')}
      onPress={() => open({ name: 'heldStop', gateStopId: id, vehicle: vehicleRef })}
    />
  );
}

interface HeldListProps {
  stops: ReadResult<GateStops>;
  round: number;
  open: ScreenProps['push'];
}

/** The vehicles held at the gate, the newest first, each opened by a tap. */
export function HeldList({ stops, round, open }: HeldListProps) {
  const { reasons } = useStopReasons(round);
  if (stops.kind === 'loading') return <MessageText messageKey="floor.gate.held.loading" />;
  if (stops.kind === 'failed') {
    return (
      <FieldCard tone="error">
        <MessageText messageKey={gateFailureKey(stops.error, HELD_FAILURE)} />
      </FieldCard>
    );
  }
  const { rows, nextPageToken } = stops.value;
  return (
    <>
      {rows.length === 0 && <MessageText messageKey="floor.gate.held.empty" />}
      {rows.map((stop) => (
        <HeldRow key={stop.id} stop={stop} reasons={reasons} open={open} />
      ))}
      {nextPageToken !== null && (
        <MessageText messageKey="floor.gate.held.older" variant="support" />
      )}
    </>
  );
}
