import { useState } from 'react';
import {
  finishInspectionSchema,
  finishUnitSchema,
  recordDefectSchema,
  voidResultLineSchema,
  type FinishInspectionInput,
  type Quantity,
} from '@loomtiq/contracts';
import type { InspectionOutcome, QualityInspectionApi } from '@loomtiq/quality/ui';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved, refusalSentence } from '@loomtiq/write/envelope';

/** One defect the inspector adds. `zone` is null when none was chosen; `along` when no position was given. */
export interface DefectEntry {
  inspectionUnitId: string;
  defectCode: string;
  severityClass: string;
  zone: string | null;
  along: Quantity | null;
}

type IntentIds = ReturnType<typeof useIntentCommandId>;

/** Every field of the defect, so an edited form is a new intent and never reuses the old id. */
function defectIntent(entry: DefectEntry): string {
  const { inspectionUnitId, defectCode, severityClass, zone, along } = entry;
  const position = along === null ? '' : `${along.value}${along.unit}`;
  return `defect:${inspectionUnitId}:${defectCode}:${severityClass}:${zone ?? ''}:${position}`;
}

/**
 * Runs one send at a time and keeps what it says: a problem to show, and whether it is running.
 * The run is read again after every attempt, so the screen shows what the server holds.
 */
function useSend(refresh: () => Promise<void>) {
  const t = useMessages();
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  /** True when the server accepted the command. `send` returns undefined for a command that fails its contract. */
  async function perform(
    ids: IntentIds,
    send: () => Promise<InspectionOutcome<unknown> | undefined>,
  ): Promise<boolean> {
    setProblem(null);
    setIsBusy(true);
    try {
      const outcome = await send();
      if (outcome === undefined) {
        setProblem(t('inspection.capture.error.invalidCommand'));
        return false;
      }
      ids.finish();
      if (!outcome.ok) setProblem(refusalSentence(outcome.failure));
      return outcome.ok;
    } catch (error) {
      if (isAlreadySaved(error)) {
        ids.finish();
        setProblem(t('form.held.alreadySaved'));
        return false;
      }
      setProblem(t('inspection.capture.error.sendCommand'));
      return false;
    } finally {
      await refresh();
      setIsBusy(false);
    }
  }

  return { perform, problem, isBusy };
}

/**
 * Adds a defect, voids one and finishes a unit. Each kind of send has its own command id that a
 * retry reuses when the answer never came; an answer, accepted or refused, ends the intent.
 */
export function useCaptureCommands(api: QualityInspectionApi, refresh: () => Promise<void>) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const { perform, problem, isBusy } = useSend(refresh);
  const addIds = useIntentCommandId();
  const voidIds = useIntentCommandId();
  const finishIds = useIntentCommandId();

  const businessDate = () => branchPlainDate(new Date(), timeZone);

  function addDefect(entry: DefectEntry): Promise<boolean> {
    return perform(addIds, async () => {
      const { defectCode, severityClass, zone, along, inspectionUnitId } = entry;
      const command = recordDefectSchema.safeParse({
        commandId: addIds.commandIdFor(defectIntent(entry)),
        businessDate: businessDate(),
        inspectionUnitId,
        defectCode,
        severityClass,
        along,
        zone,
      }).data;
      return command === undefined ? undefined : api.recordDefect(command);
    });
  }

  function voidDefect(inspectionUnitId: string, lineId: string): Promise<boolean> {
    return perform(voidIds, async () => {
      const command = voidResultLineSchema.safeParse({
        commandId: voidIds.commandIdFor(`void:${lineId}`),
        businessDate: businessDate(),
        inspectionUnitId,
        lineKind: 'defect',
        lineId,
        reason: t('inspection.capture.defect.voidReason'),
      }).data;
      return command === undefined ? undefined : api.voidLine(command);
    });
  }

  function finishUnit(inspectionUnitId: string): Promise<boolean> {
    return perform(finishIds, async () => {
      const command = finishUnitSchema.safeParse({
        commandId: finishIds.commandIdFor(`finish:${inspectionUnitId}`),
        businessDate: businessDate(),
        inspectionUnitId,
      }).data;
      return command === undefined ? undefined : api.finishUnit(command);
    });
  }

  return { addDefect, voidDefect, finishUnit, problem, isBusy };
}

/**
 * Finishes the lot. The request's version is the one the screen last read; a stale one is refused.
 * When the answer never came, the next press sends the held command again: the version read since
 * then may be the one this command made.
 */
export function useFinishLot(api: QualityInspectionApi, refresh: () => Promise<void>) {
  const { timeZone } = useBranchClock();
  const { perform, problem, isBusy } = useSend(refresh);
  const { held, send } = useHeldCommand<FinishInspectionInput>();
  const ids = useIntentCommandId();

  function finishLot(requestId: string, expectedRequestVersion: number): Promise<boolean> {
    return perform(ids, async () => {
      const command =
        held ??
        finishInspectionSchema.safeParse({
          commandId: ids.commandIdFor(`finishLot:${requestId}`),
          businessDate: branchPlainDate(new Date(), timeZone),
          requestId,
          expectedRequestVersion,
        }).data;
      return command === undefined
        ? undefined
        : send(command, (sent) => api.finishInspection(sent));
    });
  }

  return { finishLot, problem, isBusy };
}
