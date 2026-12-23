import type { Reachability } from '@loomtiq/mobile-kit';
import { FloorFrame, useMobileUi } from '@loomtiq/mobile-ui';
import { useBackPress } from '../navigation/use-back-press';
import { PinEntry, usePinTries, type PadWait } from './pin-entry';
import type { PinProblem } from './pin-problem';

export interface PinStepProps {
  unitCode: string;
  connection: Reachability;
  /** The device's policy: how many digits make a PIN. */
  pinLength: number;
  padWait: PadWait;
  /** Signs in with the PIN; gives back the problem when it did not work. */
  sendPin: (pin: string) => Promise<PinProblem | undefined>;
  onBack: () => void;
}

/** The PIN of the person a badge named. The scanned code is not shown: it can be a part of a secret. */
export function PinStep(props: PinStepProps) {
  const { unitCode, connection, pinLength, sendPin, onBack } = props;
  const { t } = useMobileUi();
  const tries = usePinTries(props.padWait);
  // No way back during a call: a late success would sign the person in on the next one's screen.
  const goBack = () => {
    if (!tries.sending) {
      onBack();
    }
  };
  useBackPress(goBack);
  return (
    <FloorFrame
      titleKey="floor.pin.title"
      placeText={t('floor.status.unit', { unit: unitCode })}
      connection={connection}
      leading={tries.sending ? undefined : { kind: 'back', onPress: goBack }}
    >
      <PinEntry
        key={tries.entry}
        length={pinLength}
        tries={tries}
        onComplete={(pin) => void tries.send(() => sendPin(pin))}
      />
    </FloorFrame>
  );
}
