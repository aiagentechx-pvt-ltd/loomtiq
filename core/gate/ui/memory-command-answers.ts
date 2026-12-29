import { WriteErrorCode, writeErrorMessage, writeRefusal } from '@loomtiq/write/envelope';

export type Refusal = ReturnType<typeof writeRefusal>;

/** A failed parse as the server answers it: the first issue, named by its field. */
export function invalidCommand(error: {
  issues: readonly { message: string; path: PropertyKey[] }[];
}): Refusal {
  const issue = error.issues[0];
  return writeRefusal(
    { code: WriteErrorCode.invalid, message: issue?.message ?? 'The request is not valid.' },
    issue?.path.join('.'),
  );
}

/** Somebody else changed the record after it was read. */
export function versionConflict(): Refusal {
  return writeRefusal({
    code: WriteErrorCode.conflict,
    message: writeErrorMessage(WriteErrorCode.conflict),
  });
}

export function isRefusal(outcome: object): outcome is Refusal {
  return 'ok' in outcome;
}

/** The answers the in-memory api gave, so the same command, id and payload get the first one. */
export class CommandAnswers<Result extends object> {
  private readonly answers = new Map<string, { payloadKey: string; result: Result }>();

  /** Runs a command once. A refusal is not kept, so the same command may be tried again. */
  once(
    commandName: string,
    command: { commandId: string },
    handle: () => Result | Refusal,
  ): Result | Refusal {
    const payloadKey = JSON.stringify([commandName, command]);
    const answered = this.answers.get(command.commandId);
    if (answered) {
      return answered.payloadKey === payloadKey
        ? structuredClone(answered.result)
        : writeRefusal({
            code: WriteErrorCode.idempotencyConflict,
            message: writeErrorMessage(WriteErrorCode.idempotencyConflict),
          });
    }
    const outcome = handle();
    if (isRefusal(outcome)) {
      return outcome;
    }
    this.answers.set(command.commandId, { payloadKey, result: outcome });
    return structuredClone(outcome);
  }
}
