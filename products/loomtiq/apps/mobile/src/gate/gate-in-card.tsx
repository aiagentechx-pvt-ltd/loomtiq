import { gateCheckKeys, type GatePassRegisterRow } from '@loomtiq/contracts';
import { ButtonRow, CheckRow, FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { ConfirmChange, type useStepDate } from '../lookup/confirm-change';
import type { ScreenProps } from '../navigation/routes';
import { sealDiffers, type GateIn } from './use-gate-in';

const GATE_IN_WORDS = {
  confirm: 'floor.gate.check.gateIn',
  sending: 'floor.receive.off.sending',
  noBranchDate: 'floor.receive.off.noBranchDate',
} as const;

/** What the scanned seal says beside the one on the pass. */
function SealCard({ pass, gateIn }: { pass: GatePassRegisterRow; gateIn: GateIn }) {
  const { scannedSeal } = gateIn.draft;
  if (scannedSeal === null) return null;
  if (sealDiffers(pass, gateIn.draft)) {
    return (
      <FieldCard tone="error">
        <MessageText
          messageKey="floor.gate.check.sealDiffers"
          values={{ scanned: scannedSeal, expected: pass.sealRef ?? '' }}
        />
      </FieldCard>
    );
  }
  return (
    <FieldCard tone="ok">
      <MessageText
        messageKey={
          pass.sealRef === null ? 'floor.gate.check.sealScanned' : 'floor.gate.check.sealMatches'
        }
        values={{ scanned: scannedSeal }}
      />
    </FieldCard>
  );
}

/** The guard's checks; the ones that need a device not chosen yet are turned off with their reason. */
function ChecksCard({ pass, gateIn }: { pass: GatePassRegisterRow; gateIn: GateIn }) {
  const { draft, isLocked, toggle } = gateIn;
  const isWrongSeal = sealDiffers(pass, draft);
  return (
    <FieldCard labelKey="floor.gate.check.checks">
      {gateCheckKeys.map((key) => {
        const isSealOff = key === 'seal_intact' && isWrongSeal;
        return (
          <CheckRow
            key={key}
            labelKey={`floor.gate.check.key.${key}`}
            checked={!isSealOff && (draft.ticked?.has(key) ?? false)}
            onPress={isLocked ? undefined : () => toggle(key)}
            offReasonKey={isSealOff ? 'floor.gate.check.off.sealDiffers' : undefined}
          />
        );
      })}
      <CheckRow
        labelKey="floor.gate.check.platePhoto"
        checked={false}
        offReasonKey="floor.off.notBuilt"
      />
      <CheckRow
        labelKey="floor.gate.check.rfid"
        checked={false}
        offReasonKey="floor.off.noHardware"
      />
      <CheckRow
        labelKey="floor.gate.check.weighbridge"
        checked={false}
        offReasonKey="floor.off.noHardware"
      />
    </FieldCard>
  );
}

interface GateInCardProps extends Pick<ScreenProps, 'connection'> {
  pass: GatePassRegisterRow;
  gateIn: GateIn;
  date: ReturnType<typeof useStepDate>;
}

/** The seal, the checks and the three answers of MOB-GatePass. */
export function GateInCard({ pass, gateIn, date, connection }: GateInCardProps) {
  return (
    <>
      <SealCard pass={pass} gateIn={gateIn} />
      <ChecksCard pass={pass} gateIn={gateIn} />
      <ButtonRow>
        <FieldButton labelKey="floor.gate.check.reject" />
        <FieldButton labelKey="floor.gate.check.hold" />
      </ButtonRow>
      <ConfirmChange
        words={GATE_IN_WORDS}
        connection={connection}
        date={date}
        sending={gateIn.sending}
        resend={gateIn.resend}
        onConfirm={() => void gateIn.confirm(date.readDateNow)}
      />
    </>
  );
}
