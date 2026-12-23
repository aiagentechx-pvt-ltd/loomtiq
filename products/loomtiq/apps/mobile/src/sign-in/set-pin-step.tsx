import { useState } from 'react';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  FieldButton,
  FieldCard,
  FloorFrame,
  MenuSheet,
  MessageText,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useAnnouncement } from '../language/use-announcement';
import { useBackPress } from '../navigation/use-back-press';
import { PinEntry, usePinTries, type PadWait } from './pin-entry';
import type { NewPinOutcome } from './floor-sign-in';
import { useUnattendedStep } from './use-unattended-step';

export interface SetPinStepProps {
  unitCode: string;
  connection: Reachability;
  /** The device's policy: how many digits make a PIN. */
  pinLength: number;
  /** After this time with no progress the step is left. */
  idleMinutes: number;
  padWait: PadWait;
  /** Sets the PIN and signs in; gives back what to say when the person is not signed in. */
  sendNewPin: (newPin: string) => Promise<NewPinOutcome | undefined>;
  /** Back to the sign-in screen. */
  onLeave: () => void;
}

/** The PIN was sent and no clear answer came: another one must not be asked for here. */
function MaybeSetCard({ onLeave }: { onLeave: () => void }) {
  useAnnouncement('floor.enrol.maybeSet');
  return (
    <>
      <FieldCard tone="warning">
        <MessageText messageKey="floor.enrol.maybeSet" />
      </FieldCard>
      <FieldButton labelKey="floor.device.done" tone="primary" onPress={onLeave} />
    </>
  );
}

/** Asks first: the temporary PIN is used up, so leaving costs the person a new one. */
function LeaveSheet({
  visible,
  onStay,
  onLeave,
}: {
  visible: boolean;
  onStay: () => void;
  onLeave: () => void;
}) {
  return (
    <MenuSheet visible={visible} onClose={onStay} titleKey="floor.enrol.leaveTitle" edge="bottom">
      <MessageText messageKey="floor.enrol.leaveHint" />
      <FieldButton labelKey="floor.enrol.stay" tone="primary" onPress={onStay} />
      <FieldButton labelKey="floor.enrol.leave" onPress={onLeave} />
    </MenuSheet>
  );
}

/** Choosing a PIN: entered, entered again, then sent. Any problem starts over with an empty pad. */
function useNewPin({ sendNewPin, padWait }: SetPinStepProps) {
  const tries = usePinTries(padWait);
  const [chosenPin, setChosenPin] = useState<string>();
  const [maybeSet, setMaybeSet] = useState(false);

  const takePin = (pin: string) => {
    if (chosenPin === undefined) {
      setChosenPin(pin);
      tries.startEntry();
      return;
    }
    if (pin !== chosenPin) {
      setChosenPin(undefined);
      tries.startEntry({ messageKey: 'floor.enrol.mismatch' });
      return;
    }
    void tries.send(async () => {
      const outcome = await sendNewPin(pin);
      setChosenPin(undefined);
      if (outcome?.kind === 'maybeSet') {
        setMaybeSet(true);
        return undefined;
      }
      return outcome?.problem;
    });
  };

  return { tries, confirming: chosenPin !== undefined, maybeSet, takePin };
}

/** A person whose temporary PIN was right chooses their own, and is then signed in. */
export function SetPinStep(props: SetPinStepProps) {
  const { t } = useMobileUi();
  const { tries, confirming, maybeSet, takePin } = useNewPin(props);
  const [leaving, setLeaving] = useState(false);
  const goBack = () => {
    if (maybeSet) {
      props.onLeave();
      return;
    }
    if (!tries.sending) {
      setLeaving(true);
    }
  };
  useBackPress(goBack);
  useUnattendedStep({
    idleMinutes: props.idleMinutes,
    // Answering the question to leave is progress too.
    progress: `${tries.entry} ${leaving}`,
    paused: tries.sending,
    onLeave: props.onLeave,
  });
  return (
    <FloorFrame
      titleKey="floor.enrol.title"
      placeText={t('floor.status.unit', { unit: props.unitCode })}
      connection={props.connection}
      leading={tries.sending ? undefined : { kind: 'back', onPress: goBack }}
    >
      {maybeSet ? (
        <MaybeSetCard onLeave={props.onLeave} />
      ) : (
        <PinEntry
          key={tries.entry}
          hintKey={confirming ? 'floor.enrol.confirm' : 'floor.enrol.hint'}
          length={props.pinLength}
          tries={tries}
          onComplete={takePin}
        />
      )}
      {/* Never over a running call: a late success would sign in a person who has left. */}
      <LeaveSheet
        visible={leaving && !tries.sending && !maybeSet}
        onStay={() => setLeaving(false)}
        onLeave={props.onLeave}
      />
    </FloorFrame>
  );
}
