import {
  errorClasses,
  externalReferenceSchema,
  integrationLimits,
  type ErrorClass,
} from '@loomtiq/contracts';
import { z } from 'zod';
import type {
  AdapterTarget,
  FindResult,
  IntegrationAdapter,
  OutboundDocument,
  SendResult,
} from './adapter-port';
import { isStorable } from './stored-message';
import { withinTimeLimit } from './time-limit';

const RETRY_AFTER_SECONDS_MAX = integrationLimits.retryWaitMinutesMax * 60;

/** Far more than a document number or line needs. An audit value takes no more than 8 KiB. */
const REFERENCE_LENGTH_MAX = 1_000;

const adapterReferenceSchema = externalReferenceSchema
  .omit({ unitMappingsVersion: true, sandbox: true })
  .refine(
    ({ system, documentNumber, year, lines }) =>
      [system, documentNumber ?? '', year ?? '', ...lines.map((line) => line.externalLine)].every(
        (text) => text.length <= REFERENCE_LENGTH_MAX && isStorable(text),
      ),
    `The external reference has text that cannot be stored: more than ${REFERENCE_LENGTH_MAX} characters, or a character that is not text.`,
  );

/** What one try came to. It is stored through a command, so it is checked like any input. */
export const tryAnswerSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('arrived'),
    /** Found by its reference, so nothing was sent this time. */
    found: z.boolean(),
    externalReference: adapterReferenceSchema,
  }),
  /** Looked up only, and not there: it can be sent as things are now. */
  z.object({ kind: z.literal('absent') }),
  z.object({
    kind: z.literal('failed'),
    errorClass: z.enum(errorClasses),
    message: z.string(),
    retryAfterSeconds: z.number().int().min(1).max(RETRY_AFTER_SECONDS_MAX).nullable(),
    arrivalCanBeLookedUp: z.boolean(),
    /** False when the adapter was not asked to send. */
    sent: z.boolean(),
  }),
]);
export type TryAnswer = z.infer<typeof tryAnswerSchema>;
type FailedAnswer = Extract<TryAnswer, { kind: 'failed' }>;

/** A claimed delivery, ready for the adapter. */
export interface ClaimedDocument {
  readonly document: OutboundDocument;
  readonly action: 'send' | 'look_up';
  readonly triedBefore: boolean;
  /** The last try may have arrived. */
  readonly outcomeUnknown: boolean;
}

interface AdapterCall {
  readonly adapter: IntegrationAdapter;
  readonly target: AdapterTarget;
  /** For each call, so a retry that looks up first can take twice as long. */
  readonly limitMs: number;
}

const NOBODY_CAN_TELL =
  'The document may have arrived, and the external system cannot say. Look for it there: retry when it is not there, mark it posted when it is.';

const FOUND_BUT_UNREADABLE =
  'The external system has the document, but its reference cannot be stored. Mark it posted, with its number.';

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function failed(
  errorClass: ErrorClass,
  message: string,
  rest: Partial<Pick<FailedAnswer, 'retryAfterSeconds' | 'arrivalCanBeLookedUp' | 'sent'>> = {},
): FailedAnswer {
  return {
    kind: 'failed',
    errorClass,
    message,
    retryAfterSeconds: null,
    arrivalCanBeLookedUp: true,
    sent: false,
    ...rest,
  };
}

/** Whole seconds within what a connection may wait. Null when the external system gave no real number. */
function usableWait(seconds: number | null): number | null {
  return seconds === null || !Number.isFinite(seconds)
    ? null
    : Math.min(Math.max(Math.ceil(seconds), 1), RETRY_AFTER_SECONDS_MAX);
}

function answerOf(result: SendResult, arrivalCanBeLookedUp: boolean): TryAnswer {
  const answer =
    result.kind === 'sent'
      ? { kind: 'arrived', found: false, externalReference: result.externalReference }
      : failed(result.errorClass, result.message, {
          retryAfterSeconds: usableWait(result.retryAfterSeconds),
          arrivalCanBeLookedUp,
          sent: true,
        });
  return tryAnswerSchema.parse(answer);
}

/** Whatever is thrown, the document may be there: a time limit, a lost line, or an answer that does not fit. */
async function send(
  { adapter, target, limitMs }: AdapterCall,
  document: OutboundDocument,
): Promise<TryAnswer> {
  const { lookupByReference } = adapter.capabilities;
  try {
    const result = await withinTimeLimit(limitMs, (signal) =>
      adapter.send(target, document, signal),
    );
    return answerOf(result, lookupByReference);
  } catch (error) {
    return failed('unknown_outcome', messageOf(error), {
      arrivalCanBeLookedUp: lookupByReference,
      sent: true,
    });
  }
}

/** The answer that ends the try before anything is sent. Null when the document can go out. */
function endsBeforeSending(
  { action, outcomeUnknown }: ClaimedDocument,
  found: FindResult,
): TryAnswer | null {
  if (found.kind === 'found') {
    const arrived = { kind: 'arrived', found: true, externalReference: found.externalReference };
    const answer = tryAnswerSchema.safeParse(arrived);
    // It would not fit the next time either, so a person settles it.
    return answer.success
      ? answer.data
      : failed('unknown_outcome', FOUND_BUT_UNREADABLE, { arrivalCanBeLookedUp: false });
  }
  if (outcomeUnknown && found.kind === 'cannot_tell') {
    return failed('unknown_outcome', NOBODY_CAN_TELL, { arrivalCanBeLookedUp: false });
  }
  return action === 'look_up' ? { kind: 'absent' } : null;
}

/**
 * One try of a delivery. A document that was tried before is looked up by its reference first, so a
 * retry never posts it twice. It runs outside any transaction, and it does not throw: what goes
 * wrong is an answer too.
 */
export async function askAdapter(call: AdapterCall, claimed: ClaimedDocument): Promise<TryAnswer> {
  const { adapter, target, limitMs } = call;
  const { document, triedBefore, outcomeUnknown } = claimed;
  if (triedBefore) {
    try {
      const found = adapter.capabilities.lookupByReference
        ? await withinTimeLimit(limitMs, (signal) =>
            adapter.findByReference(target, document, signal),
          )
        : ({ kind: 'cannot_tell' } as const);
      const answer = endsBeforeSending(claimed, found);
      if (answer) {
        return answer;
      }
    } catch (error) {
      // Nothing was sent now, so an outcome that was known stays known.
      return failed(outcomeUnknown ? 'unknown_outcome' : 'system_down', messageOf(error));
    }
  }
  return send(call, document);
}
