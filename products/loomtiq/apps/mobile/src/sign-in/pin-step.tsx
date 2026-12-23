import type { Reachability } from '@loomtiq/mobile-kit';
import { FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useBackPress } from '../navigation/use-back-press';
import { PinEntry, usePinTries, type PadWait } from './pin-entry';
import type { PinProblem } from './pin-problem';
import { useUnattendedStep } from './use-unattended-step';

export interface PinStepProps {
  unitCode: string;
  connection: Reachability;
  /** The device's policy: how many digits make a PIN. */
  pinLength: number;
  /** After this time with no progress the step is left. */
  idleMinutes: number;
  padWait: PadWait;
  /** The name on the pressed tile, or the typed employee ID; left out after a badge, which names nobody on screen. */
  shownName?: string;
  /** Signs in with the PIN; gives back the problem when it did not work. */
  sendPin: (pin: string) => Promise<PinProblem | undefined>;
  onBack: () => void;
}

/** The PIN of the person a badge, a tile or a typed employee ID named. A scanned code is not shown: it can be a part of a secret. */
export function PinStep(props: PinStepProps) {
  const { unitCode, connection, pinLength, shownName, sendPin, onBack } = props;
  const { t } = useMobileUi();
  const tries = usePinTries(props.padWait);
  // No way back during a call: a late success would sign the person in on the next one's screen.
  const goBack = () => {
    if (!tries.sending) {
      onBack();
    }
  };
  useBackPress(goBack);
  useUnattendedStep({
    idleMinutes: props.idleMinutes,
    progress: tries.entry,
    paused: tries.sending,
    onLeave: onBack,
  });
  return (
    <FloorFrame
      titleKey="floor.pin.title"
      placeText={t('floor.status.unit', { unit: unitCode })}
      connection={connection}
      leading={tries.sending ? undefined : { kind: 'back', onPress: goBack }}
    >
      {shownName !== undefined && (
        <MessageText messageKey="floor.pin.signingInAs" values={{ name: shownName }} />
      )}
      <PinEntry
        key={tries.entry}
        length={pinLength}
        tries={tries}
        onComplete={(pin) => void tries.send(() => sendPin(pin))}
      />
    </FloorFrame>
  );
}
