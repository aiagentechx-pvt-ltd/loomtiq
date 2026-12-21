import { useState } from 'react';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldButton, FieldCard, MessageText, type FloorTrailing } from '@loomtiq/mobile-ui';
import type { ScreenProps } from '../navigation/routes';
import { PAUSE_REASONS, reasonSent, type PauseReason } from './pause-reasons';
import type { ReceiptFreshness } from './receive-read';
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
 * answer yet is sent again as it was. The reasons close by themselves when the state changes.
 */
export function useUnloadingControl(input: ControlInput) {
  const { state, action } = input;
  const [askedIn, setAskedIn] = useState<UnloadingState>();
  if (askedIn !== undefined && askedIn !== state) setAskedIn(undefined);
  const sendsAgain = action.unansweredAction !== undefined;
  const next = action.unansweredAction ?? (state === 'running' ? 'pause' : 'resume');
  const offReasonKey = controlOffReason(input);
  const trailing: FloorTrailing = {
    labelKey: buttonLabel(next, sendsAgain),
    glyph: next,
    onPress: () => {
      if (next === 'pause' && !sendsAgain) setAskedIn(state);
      else void action.send(next, null);
    },
    offReasonKey,
  };
  const choose = (reason: PauseReason) => {
    setAskedIn(undefined);
    void action.send('pause', reasonSent(reason));
  };
  return {
    trailing,
    offReasonKey,
    asking: askedIn === state && offReasonKey === undefined,
    choose,
    keepUnloading: () => setAskedIn(undefined),
  };
}

interface PauseReasonsProps {
  choose: (reason: PauseReason) => void;
  keepUnloading: () => void;
}

/** The reasons a pause is asked for: the contract requires one. */
export function PauseReasons({ choose, keepUnloading }: PauseReasonsProps) {
  return (
    <FieldCard>
      <MessageText messageKey="floor.receive.pauseWhy" />
      {PAUSE_REASONS.map((reason) => (
        <FieldButton key={reason} labelKey={reason} onPress={() => choose(reason)} />
      ))}
      <FieldButton labelKey="floor.receive.keepUnloading" onPress={keepUnloading} />
    </FieldCard>
  );
}
