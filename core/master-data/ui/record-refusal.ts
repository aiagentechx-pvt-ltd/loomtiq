import type { AttributeInput } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import {
  CommandNotJudgedError,
  fieldsFromIssues,
  WriteErrorCode,
  type FieldError,
  type WriteFailureBody,
} from '@loomtiq/write/envelope';
import type { ZodError } from 'zod';
import { attributeField, isAttributeField } from './attribute-draft';

/** Why a save was refused: messages under their fields, and the others above the form. */
export interface RecordFormErrors {
  readonly byField: Readonly<Record<string, string>>;
  readonly others: readonly string[];
}

export const noErrors: RecordFormErrors = { byField: {}, others: [] };

const HTTP_UNAUTHORIZED = 401;

/** A sent value is named by its place in the list, a missing one by its code. */
const SENT_ATTRIBUTE = /^attributes\[(\d+)\]/;

/**
 * Puts each message at its field. The kit's `mapWriteFailure` does not know the place of a sent
 * attribute, and drops the messages of fields that are not shown.
 */
export function recordFormErrors(
  { message: general, fields: refusals = [] }: WriteFailureBody,
  { sent, fields }: { sent: readonly AttributeInput[]; fields: readonly { name: string }[] },
): RecordFormErrors {
  if (refusals.length === 0) {
    return { byField: {}, others: [general] };
  }
  const shownFields = fields.map(({ name }) => name);
  const byField: Record<string, string> = {};
  const others: string[] = [];
  for (const { field, message } of refusals) {
    const name = fieldNameOf(field, sent);
    if (!shownFields.includes(name)) {
      others.push(message);
    } else {
      byField[name] = byField[name] ? `${byField[name]} ${message}` : message;
    }
  }
  return { byField, others };
}

function fieldNameOf(field: string, sent: readonly AttributeInput[]): string {
  const place = SENT_ATTRIBUTE.exec(field)?.[1];
  const attribute = place === undefined ? undefined : sent[Number(place)];
  return attribute ? attributeField(attribute.code) : field;
}

export function withoutFieldError(errors: RecordFormErrors, field: string): RecordFormErrors {
  return keepFieldErrors(errors, (name) => name !== field);
}

/** Another class requires other attributes, so what was wrong with them no longer holds. */
export function withoutClassErrors(errors: RecordFormErrors): RecordFormErrors {
  return keepFieldErrors(errors, (name) => name !== 'itemClass' && !isAttributeField(name));
}

function keepFieldErrors(
  errors: RecordFormErrors,
  isKept: (field: string) => boolean,
): RecordFormErrors {
  const byField = Object.entries(errors.byField).filter(([name]) => isKept(name));
  return { ...errors, byField: Object.fromEntries(byField) };
}

/** Why the server turned a call away before it read it. Null when there was no usable answer at all. */
export function turnedAwayReason(error: unknown): string | null {
  if (!(error instanceof CommandNotJudgedError) || error.outcome !== 'notJudged') {
    return null;
  }
  return error.status === HTTP_UNAUTHORIZED
    ? translate('floor.receive.action.signedOut')
    : error.message;
}

interface Refused {
  ok: false;
  failure: WriteFailureBody;
}

/** The answer to a draft that breaks the contract, in the shape of a refusal by the server. */
export function refusedByContract(error: ZodError): Refused {
  return refusedFields(fieldsFromIssues(error.issues));
}

export function refusedFields(fields: FieldError[]): Refused {
  const message = translate('form.validation.summary');
  return { ok: false, failure: { code: WriteErrorCode.invalid, message, fields } };
}
