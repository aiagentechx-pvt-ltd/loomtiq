import { useState } from 'react';
import { gateCheckKeys, type GatePassRegisterRow } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { CheckRow, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { wordsNotice } from '../commands/send-failure';
import { ConfirmChange, useStepDate } from '../lookup/confirm-change';
import { FieldScanDock } from '../scan/scan-handling';
import { PassPage, type OpenPassProps } from './pass-page';
import { PassStopSheet, StopButtons, usePassStop } from './pass-stop';
import { RecordedCard } from './recorded-card';
import {
  isCheckPassed,
  sealDiffers,
  useGateIn,
  type GateCheckKey,
  type GateIn,
} from './use-gate-in';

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

/** Why the vehicle cannot be stopped now: a gate-in on its way, or no network. */
function stopOffReason(
  connection: Reachability,
  { sending, resend }: GateIn,
): MessageKey | undefined {
  if (sending) return 'floor.receive.off.sending';
  if (resend) return 'floor.gate.check.off.unanswered';
  return connection === 'offline' ? 'floor.off.needsNetwork' : undefined;
}

/** Why a check cannot be ticked now, or nothing when it can. */
function checkOffReason(
  key: GateCheckKey,
  pass: GatePassRegisterRow,
  { draft, sending, resend }: GateIn,
): MessageKey | undefined {
  if (sending) return 'floor.receive.off.sending';
  if (resend) return 'floor.gate.check.off.unanswered';
  const isWrongSeal = key === 'seal_intact' && sealDiffers(pass, draft);
  return isWrongSeal ? 'floor.gate.check.off.sealDiffers' : undefined;
}

/** The guard's checks; the ones that need a device not chosen yet are turned off with their reason. */
function ChecksCard({ pass, gateIn }: { pass: GatePassRegisterRow; gateIn: GateIn }) {
  return (
    <FieldCard labelKey="floor.gate.check.checks">
      {gateCheckKeys.map((key) => (
        <CheckRow
          key={key}
          labelKey={`floor.gate.check.key.${key}`}
          checked={isCheckPassed(key, pass, gateIn.draft)}
          onPress={() => gateIn.toggle(key)}
          offReasonKey={checkOffReason(key, pass, gateIn)}
        />
      ))}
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

/** An inbound pass: the seal, the checks and the three answers of MOB-GatePass while its vehicle is expected. */
export function InboundPass(props: OpenPassProps) {
  const { screen, row, readAgain } = props;
  const { connection, person } = screen;
  const date = useStepDate(connection);
  const gateIn = useGateIn(row, person.employeeCode, readAgain);
  const stop = usePassStop(gateIn.keptUnder, connection);
  const [lastCode, setLastCode] = useState<string>();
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
  const dock = (
    <FieldScanDock
      onScan={(code) => {
        setLastCode(code);
        gateIn.scanSeal(code);
      }}
      lastCode={lastCode}
      placeholderKey="floor.gate.check.scanSeal"
      onCameraRefused={() => gateIn.setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
    />
  );
  return (
    <PassPage {...page} dock={dock}>
      <SealCard pass={row} gateIn={gateIn} />
      <ChecksCard pass={row} gateIn={gateIn} />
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
