import { FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { ConfirmChange, useStepDate } from '../lookup/confirm-change';
import { PassPage, type OpenPassProps } from './pass-page';
import { RecordedCard } from './recorded-card';
import { useDispatchGateOut } from './use-dispatch-gate-out';

const GATE_OUT_WORDS = {
  confirm: 'floor.gate.out.confirm',
  sending: 'floor.receive.off.sending',
  noBranchDate: 'floor.receive.off.noBranchDate',
} as const;

/** An outbound pass: the guard checks the vehicle by eye and confirms that the dispatch leaves. */
export function OutboundPass({ screen, row, round, readAgain }: OpenPassProps) {
  const { connection, person } = screen;
  const date = useStepDate(connection);
  const gateOut = useDispatchGateOut(row, person.employeeCode, readAgain);
  return (
    <PassPage screen={screen} row={row} round={round} notice={gateOut.notice}>
      {row.state === 'issued' && gateOut.isSaved && (
        <RecordedCard messageKey="floor.gate.out.recorded" readAgain={readAgain} />
      )}
      {row.state === 'issued' && !gateOut.isSaved && (
        <>
          <FieldCard>
            <MessageText messageKey="floor.gate.out.about" variant="support" />
          </FieldCard>
          <ConfirmChange
            words={GATE_OUT_WORDS}
            connection={connection}
            date={date}
            sending={gateOut.sending}
            resend={gateOut.resend}
            onConfirm={() => void gateOut.confirm(date.readDateNow)}
          />
        </>
      )}
    </PassPage>
  );
}
