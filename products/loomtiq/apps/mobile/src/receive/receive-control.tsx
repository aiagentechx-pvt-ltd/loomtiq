import { useState } from 'react';
import { purchasingLimits, type GoodsReceiptDetail } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  FieldButton,
  FieldCard,
  MessageText,
  TextField,
  type FloorTrailing,
} from '@loomtiq/mobile-ui';
import type { ScreenProps } from '../navigation/routes';
import { FIXED_PAUSE_REASONS, reasonSent, type FixedPauseReason } from './pause-reasons';
import type { ReceiptFreshness } from './receive-read';
import { useTypedReason } from './use-typed-reason';
import type { useUnloadingAction } from './use-unloading-action';

type UnloadingState = GoodsReceiptDetail['unloading']['state'];
type Action = ReturnType<typeof useUnloadingAction>;

interface ControlInput {
  state: UnloadingState;
  freshness: ReceiptFreshness;
  action: Action;
  connection: ScreenProps['connection'];
}

/** Why Pause or Resume is off, or nothing when it may be pressed. */
function controlOffReason({
  state,
  freshness,
  action,
  connection,
}: ControlInput): MessageKey | undefined {
  if (action.sending || freshness.kind === 'reading') return 'floor.receive.off.sending';
  if (freshness.kind === 'old') return 'floor.receive.off.stale';
  if (state === 'not_started' || state === 'completed') return 'floor.receive.off.notUnloading';
  return connection === 'offline' ? 'floor.off.needsNetwork' : undefined;
}

/** The header button's name: what a press does, which after a send with no answer is sending it again. */
function buttonLabel(next: 'pause' | 'resume', sendsAgain: boolean): MessageKey {
  if (next === 'pause') return sendsAgain ? 'floor.receive.pauseAgain' : 'floor.receive.pause';
  return sendsAgain ? 'floor.receive.resumeAgain' : 'floor.receive.resume';
}

/**
 * Pause or Resume, as the header button, and the reasons a pause asks for first. A send with no
 * answer yet is sent again as it was. The reasons close by themselves when the state changes. A
 * typed reason is kept here, so it outlives the moments the button is off (offline, reading again).
 */
export function useUnloadingControl(input: ControlInput) {
  const { state, action } = input;
  const [askedIn, setAskedIn] = useState<UnloadingState>();
  if (askedIn !== undefined && askedIn !== state) setAskedIn(undefined);
  const sendsAgain = action.unansweredAction !== undefined;
  const next = action.unansweredAction ?? (state === 'running' ? 'pause' : 'resume');
  const offReasonKey = controlOffReason(input);
  const pauseFor = (reason: string) => {
    setAskedIn(undefined);
    void action.send('pause', reason);
  };
  const typedReason = useTypedReason(pauseFor);
  const askForReason = () => {
    typedReason.close();
    setAskedIn(state);
  };
  const trailing: FloorTrailing = {
    labelKey: buttonLabel(next, sendsAgain),
    glyph: next,
    onPress: () => {
      if (next === 'pause' && !sendsAgain) askForReason();
      else void action.send(next, null);
    },
    offReasonKey,
  };
  return {
    trailing,
    offReasonKey,
    asking: askedIn === state && offReasonKey === undefined,
    choose: (reason: FixedPauseReason) => pauseFor(reasonSent(reason)),
    typedReason,
    keepUnloading: () => setAskedIn(undefined),
  };
}

type TypedReason = ReturnType<typeof useTypedReason>;

/** "Other", and once it is pressed the field for the reason with its own send button. */
function OtherReason({ typedReason }: { typedReason: TypedReason }) {
  if (typedReason.text === undefined) {
    return <FieldButton labelKey="floor.receive.pauseReason.other" onPress={typedReason.open} />;
  }
  return (
    <>
      <TextField
        labelKey="floor.receive.pauseReason.typed"
        text={typedReason.text}
        onChangeText={typedReason.write}
        limit={purchasingLimits.reasonLength}
        errorKey={typedReason.errorKey}
      />
      <FieldButton
        labelKey="floor.receive.pauseReason.send"
        tone="primary"
        onPress={typedReason.send}
      />
    </>
  );
}

interface PauseReasonsProps {
  choose: (reason: FixedPauseReason) => void;
  typedReason: TypedReason;
  keepUnloading: () => void;
}

/** The reasons a pause is asked for: the contract requires one. */
export function PauseReasons({ choose, typedReason, keepUnloading }: PauseReasonsProps) {
  return (
    <FieldCard>
      <MessageText messageKey="floor.receive.pauseWhy" />
      {FIXED_PAUSE_REASONS.map((reason) => (
        <FieldButton key={reason} labelKey={reason} onPress={() => choose(reason)} />
      ))}
      <OtherReason typedReason={typedReason} />
      <FieldButton labelKey="floor.receive.keepUnloading" onPress={keepUnloading} />
    </FieldCard>
  );
}
