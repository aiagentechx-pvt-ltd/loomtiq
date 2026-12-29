import { useCallback, useEffect, useState } from 'react';
import {
  recordCharacteristicResultSchema,
  voidResultLineSchema,
  type InspectionRun,
  type InspectionSetup,
  type InspectionStandard,
  type RecordCharacteristicResultInput,
  type VoidResultLineInput,
} from '@loomtiq/contracts';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';
import { branchPlainDate, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { isAlreadySaved, refusalSentence } from '@loomtiq/write/envelope';

/** What the inspector chooses a defect from: the severity classes, zones and defects the setup lists. */
export type DefectCatalogue = Pick<InspectionSetup, 'severityClasses' | 'zones' | 'defects'>;

export type InspectionRunState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'none' }
  /** `standard` is null when the setup no longer lists the standard the run was started with. */
  | {
      kind: 'ready';
      run: InspectionRun;
      standard: InspectionStandard | null;
      catalogue: DefectCatalogue;
      removalReasons: InspectionSetup['unitRemovalReasons'];
    };

/** The request's run as the server last answered it. A refresh keeps the run on screen until the new one arrives. */
export function useInspectionRun(api: QualityInspectionApi, requestId: string) {
  const [state, setState] = useState<InspectionRunState>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const [run, setup] = await Promise.all([api.run(requestId), api.setup()]);
      setState(
        run === null
          ? { kind: 'none' }
          : {
              kind: 'ready',
              run,
              standard:
                setup.standards.find(
                  (candidate) =>
                    candidate.code === run.standard.code &&
                    candidate.version === run.standard.version,
                ) ?? null,
              catalogue: {
                severityClasses: setup.severityClasses,
                zones: setup.zones,
                defects: setup.defects,
              },
              removalReasons: setup.unitRemovalReasons,
            },
      );
    } catch {
      setState({ kind: 'failed' });
    }
  }, [api, requestId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const retry = () => {
    setState({ kind: 'loading' });
    void refresh();
  };
  return { state, refresh, retry };
}

/** One reading of one characteristic. `replacingLineId` is the line it corrects, when there is one. */
export interface Reading {
  inspectionUnitId: string;
  characteristicCode: string;
  value: RecordCharacteristicResultInput['value'];
  replacingLineId: string | null;
}

function sendProblemKey(error: unknown) {
  return isAlreadySaved(error) ? 'form.held.alreadySaved' : 'inspection.capture.error.send';
}

/** The refusal of a void, or null when the line is voided, by this send or by an earlier one. */
async function voidUnlessVoided(
  api: QualityInspectionApi,
  command: VoidResultLineInput,
): Promise<string | null> {
  try {
    const outcome = await api.voidLine(command);
    return outcome.ok ? null : refusalSentence(outcome.failure);
  } catch (error) {
    if (isAlreadySaved(error)) return null;
    throw error;
  }
}

/**
 * Records a reading. A correction voids the old line first and then records the new one, each
 * with its own command id that a retry of the same step reuses. The run is read again after every
 * attempt, so a reading that was voided but not recorded shows as missing.
 */
export function useRecordReading(api: QualityInspectionApi, refresh: () => Promise<void>) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function voidOldLine(reading: Reading, lineId: string): Promise<string | null> {
    const command = voidResultLineSchema.safeParse({
      commandId: ids.commandIdFor(`void:${lineId}`),
      businessDate: branchPlainDate(new Date(), timeZone),
      inspectionUnitId: reading.inspectionUnitId,
      lineKind: 'characteristic_result',
      lineId,
      reason: t('inspection.capture.voidReason'),
    }).data;
    if (command === undefined) return t('inspection.capture.error.invalid');
    const refusal = await voidUnlessVoided(api, command);
    if (refusal === null) ids.finish();
    return refusal;
  }

  async function recordNewLine(reading: Reading): Promise<string | null> {
    const { value, inspectionUnitId, characteristicCode } = reading;
    const command = recordCharacteristicResultSchema.safeParse({
      commandId: ids.commandIdFor(
        `record:${inspectionUnitId}:${characteristicCode}:${value.value}${value.unit}`,
      ),
      businessDate: branchPlainDate(new Date(), timeZone),
      inspectionUnitId,
      characteristicCode,
      value,
    }).data;
    if (command === undefined) return t('inspection.capture.error.invalid');
    const outcome = await api.recordResult(command);
    if (!outcome.ok) return refusalSentence(outcome.failure);
    ids.finish();
    return null;
  }

  /** True when the reading is recorded. */
  async function record(reading: Reading): Promise<boolean> {
    setProblem(null);
    setIsBusy(true);
    try {
      const voidProblem =
        reading.replacingLineId === null
          ? null
          : await voidOldLine(reading, reading.replacingLineId);
      const failure = voidProblem ?? (await recordNewLine(reading));
      setProblem(failure);
      return failure === null;
    } catch (error) {
      if (isAlreadySaved(error)) ids.finish();
      setProblem(t(sendProblemKey(error)));
      return false;
    } finally {
      await refresh();
      setIsBusy(false);
    }
  }

  return { record, problem, isBusy };
}
