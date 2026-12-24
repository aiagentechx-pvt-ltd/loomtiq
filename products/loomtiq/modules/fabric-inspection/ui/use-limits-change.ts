import { useState } from 'react';
import type { StandardLimits, TenantLimits } from '@loomtiq/contracts';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { failureOf, type ChangeFailure, type LimitsChange } from './change-failure';
import type { LimitsOutcome, PointLimitsApi } from './http-point-limits-api';

export interface LimitsChangeOptions {
  api: PointLimitsApi;
  limits: StandardLimits;
  /** Runs once the server has accepted a change. */
  onChanged: () => void;
}

/**
 * Sends one change at a time on the version last read. While the result of a change is not known,
 * the screen is locked and the next press sends that same change again.
 */
export function useLimitsChange({ api, limits, onChanged }: LimitsChangeOptions) {
  const t = useMessages();
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<LimitsChange>();
  const [failure, setFailure] = useState<ChangeFailure | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const { standardCode, current } = limits;

  function post(change: LimitsChange): Promise<LimitsOutcome> {
    return change.kind === 'save'
      ? api.save(standardCode, change.command)
      : api.clear(standardCode, change.command);
  }

  async function perform(change: LimitsChange) {
    setFailure(null);
    setIsBusy(true);
    try {
      const outcome = await send(change, post);
      if (outcome.ok) {
        ids.finish();
        onChanged();
      } else {
        setFailure(failureOf({ refusal: outcome.failure, change, limits }, t));
      }
    } catch (error) {
      setFailure({ words: notJudgedWords(error), fields: {} });
    } finally {
      setIsBusy(false);
    }
  }

  function save(entry: { limits: Record<string, string>; validFrom: string }) {
    const version = current?.version ?? null;
    const commandId = ids.commandIdFor(JSON.stringify(['save', entry, version]));
    return perform({ kind: 'save', command: { commandId, ...entry, version } });
  }

  /** From today the pack's limits stand again. */
  function returnToPackLimits(version: number) {
    const commandId = ids.commandIdFor(JSON.stringify(['clear', version]));
    return perform({ kind: 'clear', command: { commandId, version } });
  }

  /** Ending a planned change on the day it starts drops it. */
  function cancelPlanned(change: TenantLimits) {
    const { version, validFrom: endsOn } = change;
    const commandId = ids.commandIdFor(JSON.stringify(['cancel', endsOn, version]));
    return perform({ kind: 'clear', command: { commandId, version, endsOn } });
  }

  return {
    save,
    returnToPackLimits,
    cancelPlanned,
    /** Sends the change whose result is not known; null when there is none. */
    sendAgain: held === null ? null : () => perform(held),
    failure,
    dismissFailure: () => setFailure(null),
    isLocked: isBusy || held !== null,
  };
}
