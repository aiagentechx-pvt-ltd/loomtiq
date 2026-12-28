import { useState } from 'react';
import {
  finishInspectionSchema,
  finishUnitSchema,
  recordCharacteristicResultSchema,
  voidResultLineSchema,
  type FinishInspectionInput,
  type RecordCharacteristicResultInput,
  type VoidResultLineInput,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved, refusalSentence } from '@loomtiq/write/envelope';
import type { InspectionOutcome, QualityInspectionApi } from './quality-inspection-api';

/** One reading of one characteristic of one unit. */
export type CharacteristicReading = Pick<
  RecordCharacteristicResultInput,
  'inspectionUnitId' | 'characteristicCode' | 'value'
>;

/** The recorded line to void and why. */
export type ReadingVoid = Pick<VoidResultLineInput, 'inspectionUnitId' | 'lineId' | 'reason'>;

/** Why a command was not accepted. */
export interface CommandProblem {
  sentence: string;
  /** The code of the server's refusal. Null when the server did not refuse it. */
  refusalCode: string | null;
}

type IntentIds = ReturnType<typeof useIntentCommandId>;

/**
 * Sends one command at a time and reads the run again after every attempt, so the screen shows
 * what the server holds. Answers null when the server accepted it, or what to show.
 */
export function useSend(refresh: () => Promise<void>) {
  const t = useMessages();
  const [isBusy, setIsBusy] = useState(false);

  /** `send` returns undefined for a command that fails its contract. */
  async function perform(
    ids: IntentIds,
    send: () => Promise<InspectionOutcome<unknown>> | undefined,
  ): Promise<CommandProblem | null> {
    setIsBusy(true);
    try {
      const outcome = await send();
      if (outcome === undefined) {
        return { sentence: t('inspection.capture.error.invalidCommand'), refusalCode: null };
      }
      ids.finish();
      return outcome.ok
        ? null
        : { sentence: refusalSentence(outcome.failure), refusalCode: outcome.failure.code };
    } catch (error) {
      if (isAlreadySaved(error)) {
        ids.finish();
        return { sentence: t('form.held.alreadySaved'), refusalCode: null };
      }
      return { sentence: t('inspection.capture.error.sendCommand'), refusalCode: null };
    } finally {
      await refresh();
      setIsBusy(false);
    }
  }

  return { perform, isBusy };
}

/**
 * Records a reading, voids one and finishes a unit. A retry reuses the command id when the answer
 * never came. All three share it, so any later command retires it: a value recorded again after its
 * line was voided is a new command, never the retry of the first one.
 */
export function useCharacteristicCommands(api: QualityInspectionApi, refresh: () => Promise<void>) {
  const { timeZone } = useBranchClock();
  const { perform, isBusy } = useSend(refresh);
  const ids = useIntentCommandId();

  const businessDate = () => branchPlainDate(new Date(), timeZone);

  function record(reading: CharacteristicReading): Promise<CommandProblem | null> {
    return perform(ids, () => {
      const { inspectionUnitId, characteristicCode, value } = reading;
      const intent = `record:${inspectionUnitId}:${characteristicCode}:${value.value}${value.unit}`;
      const command = recordCharacteristicResultSchema.safeParse({
        commandId: ids.commandIdFor(intent),
        businessDate: businessDate(),
        ...reading,
      }).data;
      return command && api.recordResult(command);
    });
  }

  function voidReading({
    lineId,
    reason,
    inspectionUnitId,
  }: ReadingVoid): Promise<CommandProblem | null> {
    return perform(ids, () => {
      const command = voidResultLineSchema.safeParse({
        commandId: ids.commandIdFor(`void:${lineId}:${reason}`),
        businessDate: businessDate(),
        inspectionUnitId,
        lineKind: 'characteristic_result',
        lineId,
        reason,
      }).data;
      return command && api.voidLine(command);
    });
  }

  function finishUnit(inspectionUnitId: string): Promise<CommandProblem | null> {
    return perform(ids, () => {
      const command = finishUnitSchema.safeParse({
        commandId: ids.commandIdFor(`finish:${inspectionUnitId}`),
        businessDate: businessDate(),
        inspectionUnitId,
      }).data;
      return command && api.finishUnit(command);
    });
  }

  return { record, voidReading, finishUnit, isBusy };
}

export type CharacteristicCommands = ReturnType<typeof useCharacteristicCommands>;

/**
 * Finishes the lot. The request's version is the one the screen last read; a stale one is refused.
 * When the answer never came, the next press sends the held command again: the version read since
 * then may be the one this command made.
 */
export function useFinishLot(api: QualityInspectionApi, refresh: () => Promise<void>) {
  const { timeZone } = useBranchClock();
  const { perform, isBusy } = useSend(refresh);
  const { held, send } = useHeldCommand<FinishInspectionInput>();
  const ids = useIntentCommandId();

  function finishLot(
    requestId: string,
    expectedRequestVersion: number,
  ): Promise<CommandProblem | null> {
    return perform(ids, () => {
      const command =
        held ??
        finishInspectionSchema.safeParse({
          commandId: ids.commandIdFor(`finishLot:${requestId}`),
          businessDate: branchPlainDate(new Date(), timeZone),
          requestId,
          expectedRequestVersion,
        }).data;
      return command && send(command, (sent) => api.finishInspection(sent));
    });
  }

  return { finishLot, isBusy };
}
