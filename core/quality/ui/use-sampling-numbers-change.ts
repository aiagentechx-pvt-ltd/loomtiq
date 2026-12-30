import { useState } from 'react';
import type {
  ClearSamplingNumbersInput,
  SamplingNumbers,
  SamplingPlan,
  SetSamplingNumbersInput,
  StandardSamplingNumbers,
  TenantSamplingNumbers,
} from '@loomtiq/contracts';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { refusalSentence, WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import { settableNumberKeys } from './sampling-preview';
import type { SamplingNumbersApi, SamplingNumbersOutcome } from './sampling-numbers-api';

/** Kept whole, so that a retry sends the same change. */
type NumbersChange =
  | { kind: 'save'; command: SetSamplingNumbersInput }
  | { kind: 'clear'; command: ClearSamplingNumbersInput };

/** Why a change was not made, for the form as a whole and by the field the server names. */
interface ChangeRefusal {
  words: string | null;
  fields: Readonly<Record<string, string>>;
}

const NUMBER_FIELD = /^numbers\./;

/** A reason shows at its field, or for the change as a whole when the form has no such field. */
function refusalOf(
  failure: WriteFailureBody,
  { plan, numbers }: SamplingNumbersChangeOptions,
): ChangeRefusal {
  const formFields: readonly string[] =
    numbers.planned === null ? [...settableNumberKeys(plan), 'validFrom'] : [];
  const named = (failure.fields ?? []).map(
    ({ field, message }) => [field.replace(NUMBER_FIELD, ''), message] as const,
  );
  return {
    words:
      named.length > 0 && named.every(([field]) => formFields.includes(field))
        ? null
        : refusalSentence(failure),
    fields: Object.fromEntries(named),
  };
}

/**
 * Whether the numbers on screen are old. The server checks the dates before the version, so a date
 * that fits what is on screen can be refused too: an end, which nobody types here, or a start.
 */
function isFromOldNumbers(
  { code, fields = [] }: WriteFailureBody,
  { kind, command }: NumbersChange,
  { asOf, current }: StandardSamplingNumbers,
): boolean {
  if (code === WriteErrorCode.conflict || code === WriteErrorCode.notFound) return true;
  const isAbout = (name: string) => fields.some(({ field }) => field === name);
  if (kind === 'clear') return isAbout('endsOn');
  const startFits = (command.validFrom ?? asOf) >= asOf && !current?.validTo;
  return startFits && isAbout('validFrom');
}

interface SamplingNumbersChangeOptions {
  api: SamplingNumbersApi;
  plan: SamplingPlan;
  numbers: StandardSamplingNumbers;
  onSaved: () => void;
  /** Runs when somebody else changed the numbers since they were read. */
  onStale: () => void;
}

/** Sends a change and tells what became of it. A change whose answer is missing is kept. */
function useNumbersSender(options: SamplingNumbersChangeOptions) {
  const { api, numbers, onSaved, onStale } = options;
  const { standardCode } = numbers;
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<NumbersChange>();
  const [refusal, setRefusal] = useState<ChangeRefusal | null>(null);
  const [isSending, setIsSending] = useState(false);

  const post = (change: NumbersChange): Promise<SamplingNumbersOutcome> =>
    change.kind === 'save'
      ? api.save(standardCode, change.command)
      : api.clear(standardCode, change.command);

  function settle(outcome: SamplingNumbersOutcome, change: NumbersChange) {
    if (outcome.ok) {
      ids.finish();
      onSaved();
    } else if (isFromOldNumbers(outcome.failure, change, numbers)) {
      onStale();
    } else {
      setRefusal(refusalOf(outcome.failure, options));
    }
  }

  async function perform(change: NumbersChange) {
    setRefusal(null);
    setIsSending(true);
    try {
      settle(await send(change, post), change);
    } catch (error) {
      setRefusal({ words: notJudgedWords(error), fields: {} });
    } finally {
      setIsSending(false);
    }
  }

  return { held, perform, refusal, setRefusal, isSending, commandIdFor: ids.commandIdFor };
}

/**
 * The changes of the numbers, one at a time, on the version last read. While the answer to one is
 * missing, the form is locked and the next press sends that same change again.
 */
export function useSamplingNumbersChange(options: SamplingNumbersChangeOptions) {
  const t = useMessages();
  const sender = useNumbersSender(options);
  const { held, perform, refusal, setRefusal, commandIdFor } = sender;
  const [isReading, setIsReading] = useState(false);
  const { api, numbers, onStale } = options;

  function save(entry: { numbers: SamplingNumbers; validFrom: string }) {
    const version = numbers.current?.version ?? null;
    const commandId = commandIdFor(JSON.stringify(['save', entry, version]));
    return perform({ kind: 'save', command: { commandId, ...entry, version } });
  }

  /** Ends the numbers in use today, or a planned change on the day it would start. */
  function clear({ version }: TenantSamplingNumbers, endsOn?: string) {
    const commandId = commandIdFor(JSON.stringify(['clear', version, endsOn]));
    return perform({ kind: 'clear', command: { commandId, version, endsOn } });
  }

  /**
   * On the day a planned change starts, the same command would end the numbers in use and leave
   * the earlier ones ended. So the plan is read again before it is dropped.
   */
  async function cancelPlanned(planned: TenantSamplingNumbers) {
    setIsReading(true);
    try {
      const latest = await api.read(numbers.standardCode);
      if (latest.planned?.version === planned.version) {
        await clear(planned, planned.validFrom);
      } else {
        onStale();
      }
    } catch {
      setRefusal({ words: t('quality.standards.sampling.edit.error.read'), fields: {} });
    } finally {
      setIsReading(false);
    }
  }

  return {
    save,
    clear,
    cancelPlanned,
    /** Sends the change whose answer is missing; null when there is none. */
    sendAgain: held === null ? null : () => void perform(held),
    refusal,
    dismissRefusal: () => setRefusal(null),
    isLocked: isReading || sender.isSending || held !== null,
  };
}
