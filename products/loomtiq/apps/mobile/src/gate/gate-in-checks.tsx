import { useState } from 'react';
import { gateCheckKeys } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { CheckRow, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { wordsNotice } from '../commands/send-failure';
import { FieldScanDock } from '../scan/scan-handling';
import {
  isCheckPassed,
  sealDiffers,
  type GateArrival,
  type GateCheckKey,
  type GateIn,
} from './use-gate-in';

interface GateInPartProps {
  arrival: GateArrival;
  gateIn: GateIn;
}

/** What a scanned seal that is not a wrong one says. */
function sealWords({ sealRef, gateStopId }: GateArrival): MessageKey {
  if (gateStopId !== undefined) return 'floor.gate.held.sealScanned';
  return sealRef === null ? 'floor.gate.check.sealScanned' : 'floor.gate.check.sealMatches';
}

/** What the scanned seal says beside the one on the pass. */
function SealCard({ arrival, gateIn }: GateInPartProps) {
  const { scannedSeal } = gateIn.draft;
  if (scannedSeal === null) return null;
  if (sealDiffers(arrival, gateIn.draft)) {
    return (
      <FieldCard tone="error">
        <MessageText
          messageKey="floor.gate.check.sealDiffers"
          values={{ scanned: scannedSeal, expected: arrival.sealRef ?? '' }}
        />
      </FieldCard>
    );
  }
  return (
    <FieldCard tone="ok">
      <MessageText messageKey={sealWords(arrival)} values={{ scanned: scannedSeal }} />
    </FieldCard>
  );
}

/** Why a check cannot be ticked now, or nothing when it can. */
function checkOffReason(
  key: GateCheckKey,
  arrival: GateArrival,
  { draft, sending, resend }: GateIn,
): MessageKey | undefined {
  if (sending) return 'floor.receive.off.sending';
  if (resend) return 'floor.gate.check.off.unanswered';
  const isWrongSeal = key === 'seal_intact' && sealDiffers(arrival, draft);
  return isWrongSeal ? 'floor.gate.check.off.sealDiffers' : undefined;
}

/** The guard's checks; the ones that need a device not chosen yet are turned off with their reason. */
function ChecksCard({ arrival, gateIn }: GateInPartProps) {
  return (
    <FieldCard labelKey="floor.gate.check.checks">
      {gateCheckKeys.map((key) => (
        <CheckRow
          key={key}
          labelKey={`floor.gate.check.key.${key}`}
          checked={isCheckPassed(key, arrival, gateIn.draft)}
          onPress={() => gateIn.toggle(key)}
          offReasonKey={checkOffReason(key, arrival, gateIn)}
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

/** The seal and the guard's checks before a vehicle is let onto the site. */
export function GateInChecks(props: GateInPartProps) {
  return (
    <>
      <SealCard {...props} />
      <ChecksCard {...props} />
    </>
  );
}

/** The dock that reads the seal on the vehicle. */
export function SealDock({ gateIn }: Pick<GateInPartProps, 'gateIn'>) {
  const [lastCode, setLastCode] = useState<string>();
  return (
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
}

/** Why the vehicle cannot be stopped now: a gate-in on its way, or no network. */
export function stopOffReason(
  connection: Reachability,
  { sending, resend }: GateIn,
): MessageKey | undefined {
  if (sending) return 'floor.receive.off.sending';
  if (resend) return 'floor.gate.check.off.unanswered';
  return connection === 'offline' ? 'floor.off.needsNetwork' : undefined;
}
