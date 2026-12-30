import type { GatePassRegisterRow } from '@loomtiq/contracts';
import { ConfirmChange, useStepDate } from '../lookup/confirm-change';
import { GateInChecks, SealDock, stopOffReason } from './gate-in-checks';
import { PassPage, type OpenPassProps } from './pass-page';
import { PassStopSheet, StopButtons, usePassStop } from './pass-stop';
import { RecordedCard } from './recorded-card';
import { useGateIn, type GateArrival } from './use-gate-in';

const GATE_IN_WORDS = {
  confirm: 'floor.gate.check.gateIn',
  sending: 'floor.receive.off.sending',
  noBranchDate: 'floor.receive.off.noBranchDate',
} as const;

const arrivalOf = ({
  vehicleRef,
  driverName,
  sealRef,
  document,
}: GatePassRegisterRow): GateArrival => ({
  vehicleRef,
  driverName,
  sealRef,
  expectedReceiptIds: [document.id],
});

/** An inbound pass: the seal, the checks and the three answers of MOB-GatePass while its vehicle is expected. */
export function InboundPass(props: OpenPassProps) {
  const { screen, row, readAgain } = props;
  const { connection, person } = screen;
  const date = useStepDate(connection);
  const keptUnder = `${person.employeeCode} ${row.gatePassId}`;
  const arrival = arrivalOf(row);
  const gateIn = useGateIn(arrival, {
    keptUnder,
    isOpen: row.state === 'issued',
    onJudged: readAgain,
  });
  const stop = usePassStop(keptUnder, connection);
  const page = { screen, row, round: props.round, notice: gateIn.notice };
  if (row.state !== 'issued') return <PassPage {...page}>{null}</PassPage>;
  if (gateIn.isSaved) {
    return (
      <PassPage {...page}>
        <RecordedCard messageKey="floor.gate.check.recorded" readAgain={readAgain} />
      </PassPage>
    );
  }
  if (stop.openStop !== undefined) {
    return <PassStopSheet screen={screen} pass={row} stop={stop} openStop={stop.openStop} />;
  }
  return (
    <PassPage {...page} dock={<SealDock gateIn={gateIn} />}>
      <GateInChecks arrival={arrival} gateIn={gateIn} />
      <StopButtons stop={stop} offReasonKey={stopOffReason(connection, gateIn)} />
      <ConfirmChange
        words={GATE_IN_WORDS}
        connection={connection}
        date={date}
        sending={gateIn.sending}
        resend={gateIn.resend}
        onConfirm={() => void gateIn.confirm(date.readDateNow)}
      />
    </PassPage>
  );
}
