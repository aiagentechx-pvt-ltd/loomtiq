import { useState } from 'react';
import type { z } from 'zod';
import { useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { ProductionWriteResult } from './production-api';

export interface ProductionCommandOptions<Command, Result> {
  schema: z.ZodType<Command>;
  send: (command: Command) => Promise<ProductionWriteResult<Result>>;
  onDone: (result: Result) => void;
  /** The contract does not accept what was typed, so nothing was sent. */
  onInvalid: (error: z.ZodError) => void;
  onRefused: (failure: WriteFailureBody) => void;
  /** No answer came, or none that judges the command: these words say so. */
  onNotJudged: (words: string) => void;
}

/**
 * One command of a form or a dialog. Its id is made once for what is asked and is kept until the
 * server judges it. After a lost answer the next press sends the same id and body again, and
 * `isLocked` stays set until then, because what was typed may already be saved.
 */
export function useProductionCommand<Command extends object, Result>(
  options: ProductionCommandOptions<Command, Result>,
) {
  const ids = useIntentCommandId();
  const { held, send, notJudgedWords } = useHeldCommand<Command>();
  const [isBusy, setIsBusy] = useState(false);

  function commandOf(body: object): Command | null {
    const commandId = ids.commandIdFor(JSON.stringify(body));
    const parsed = options.schema.safeParse({ commandId, ...body });
    if (parsed.success) {
      return parsed.data;
    }
    options.onInvalid(parsed.error);
    return null;
  }

  /** Sends the body with its command id, or the command whose answer was lost. */
  async function run(body: object) {
    const command = held ?? commandOf(body);
    if (command === null || isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      const outcome = await send(command, options.send);
      ids.finish();
      if (outcome.ok) {
        options.onDone(outcome.result);
      } else {
        options.onRefused(outcome.failure);
      }
    } catch (error) {
      options.onNotJudged(notJudgedWords(error));
    } finally {
      setIsBusy(false);
    }
  }

  return { run, isBusy, isLocked: isBusy || held !== null };
}
