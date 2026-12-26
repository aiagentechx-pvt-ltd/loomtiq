import { useState } from 'react';
import {
  changeHandlingUnitStatusCommandSchema,
  handlingUnitPaths,
  moveHandlingUnitsResultSchema,
  type ChangeHandlingUnitStatusCommand,
  type HoldReason,
} from '@loomtiq/contracts';
import { newUuidV7 } from '@loomtiq/mobile-kit/device';
import { sendFailureWith, wordsNotice, type Notice } from '../commands/send-failure';
import type { BusinessDateLoad } from '../putaway/putaway-queue';
import { useUnitSend } from './use-unit-send';
import type { UnitStep } from './use-unit-step';

/** A hold that was sent, with its reason. */
export interface SentHold {
  command: ChangeHandlingUnitStatusCommand;
  reason: HoldReason;
}

interface HoldUnitInput extends UnitStep<SentHold> {
  businessDate: BusinessDateLoad;
}

const HOLD_WORDS = {
  forbidden: 'floor.lookup.hold.forbidden',
  signedOut: 'floor.putaway.signedOut',
  unknown: 'floor.lookup.hold.unknown',
} as const;

function newHold(
  unitId: string,
  reason: HoldReason,
  businessDate: string,
): ChangeHandlingUnitStatusCommand {
  return changeHandlingUnitStatusCommandSchema.parse({
    commandId: newUuidV7(),
    businessDate,
    change: 'hold',
    reasonCode: reason.code,
    lines: [{ handlingUnitId: unitId }],
  });
}

/** The hold of one unit: the choice of its reason, and the confirm that posts it once. */
export function useHoldUnit(input: HoldUnitInput) {
  const { unit, businessDate, unanswered } = input;
  const [reason, setReason] = useState(() => unanswered.get(unit.id)?.reason);
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    unanswered.has(unit.id) ? wordsNotice(HOLD_WORDS.unknown) : undefined,
  );
  const { send, sending, leave } = useUnitSend<SentHold>({
    ...input,
    path: handlingUnitPaths.changeStatus,
    resultSchema: moveHandlingUnitsResultSchema,
    failureOf: (error) => sendFailureWith(error, HOLD_WORDS),
    sendingKey: 'floor.lookup.hold.off.sending',
    showNotice: setNotice,
  });

  const confirm = () =>
    send(() =>
      reason === undefined || businessDate.kind !== 'date'
        ? undefined
        : { command: newHold(unit.id, reason, businessDate.date), reason },
    );

  return {
    reason,
    choose: setReason,
    /** While a hold is being sent or has no answer, its reason cannot change. */
    isReasonLocked: sending || unanswered.has(unit.id),
    notice,
    confirm,
    sending,
    leave,
  };
}
