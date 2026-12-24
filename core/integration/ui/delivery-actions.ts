import {
  ignoreDeliverySchema,
  integrationOperationLimits,
  markPostedManuallySchema,
  type DeliveryRow,
  type IgnoreDelivery,
  type MarkPostedManually,
  type RetryDeliveries,
} from '@loomtiq/contracts';
import { formatPlainDate, newCommandId } from '@loomtiq/ui/form';
import type { MessageKey, useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import { flowWords } from './integration-words';

/** The names of the documents go with the command, because a refusal names them by their place. */
export type DeliveryCommand = { documents: readonly string[] } & (
  | { kind: 'retry'; input: RetryDeliveries }
  | { kind: 'ignore'; input: IgnoreDelivery }
  | { kind: 'markPosted'; input: MarkPostedManually }
);

type Translate = ReturnType<typeof useMessages>;

const REFERENCE_END_LENGTH = 8;

/** A document's number. One without a number is told apart by the end of its reference. */
export function documentName(delivery: DeliveryRow, t: Translate): string {
  return (
    delivery.documentCode ??
    t('integration.runs.unnumbered', {
      flow: t(flowWords[delivery.flowKey].nameKey),
      date: formatPlainDate(delivery.businessDate),
      reference: delivery.deliveryId.slice(-REFERENCE_END_LENGTH),
    })
  );
}

export function retryCommandOf(deliveries: readonly DeliveryRow[], t: Translate): DeliveryCommand {
  return {
    kind: 'retry',
    documents: deliveries.map((delivery) => documentName(delivery, t)),
    input: {
      commandId: newCommandId(),
      deliveryIds: deliveries.map(({ deliveryId }) => deliveryId),
    },
  };
}

/** What a person types to close a document. */
export interface CloseDraft {
  reason: string;
  documentNumber: string;
  year: string;
}

/** The text of each field that does not fit. */
export type CloseProblems = Partial<Record<keyof CloseDraft, MessageKey>>;

type CloseCommand = { command: DeliveryCommand } | { problems: CloseProblems };

export function ignoreCommandOf(
  delivery: DeliveryRow,
  { reason }: CloseDraft,
  t: Translate,
): CloseCommand {
  const parsed = ignoreDeliverySchema.safeParse({
    commandId: newCommandId(),
    deliveryId: delivery.deliveryId,
    reason,
  });
  return parsed.success
    ? {
        command: { kind: 'ignore', documents: [documentName(delivery, t)], input: parsed.data },
      }
    : { problems: { reason: 'integration.runs.problem.reason' } };
}

export function markPostedCommandOf(
  delivery: DeliveryRow,
  { documentNumber, year }: CloseDraft,
  t: Translate,
): CloseCommand {
  const parsed = markPostedManuallySchema.safeParse({
    commandId: newCommandId(),
    deliveryId: delivery.deliveryId,
    documentNumber,
    year: year.trim() === '' ? null : year,
  });
  if (parsed.success) {
    return {
      command: { kind: 'markPosted', documents: [documentName(delivery, t)], input: parsed.data },
    };
  }
  const wrongFields = parsed.error.issues.map(({ path }) => path[0]);
  return {
    problems: {
      ...(wrongFields.includes('documentNumber')
        ? { documentNumber: 'integration.runs.problem.documentNumber' }
        : {}),
      ...(wrongFields.includes('year') ? { year: 'integration.runs.problem.year' } : {}),
    },
  };
}

/** The server's words, after the names of the documents it refused. */
export function refusalText(
  { message, fields = [] }: WriteFailureBody,
  { documents }: DeliveryCommand,
  t: Translate,
): string {
  const placeOfField = new Map(documents.map((_, place) => [`deliveryIds.${place}`, place]));
  placeOfField.set('deliveryId', 0);
  const refused = fields.flatMap(({ field }) => documents[placeOfField.get(field) ?? -1] ?? []);
  return refused.length === 0
    ? message
    : t('integration.runs.refused', { documents: refused.join(', '), message });
}

/** What to change in the picked documents before every action is on. Null when they all are. */
export function pickHintOf(pickedCount: number): 'pick' | 'pickOne' | 'tooMany' | null {
  if (pickedCount === 0) {
    return 'pick';
  }
  if (pickedCount > integrationOperationLimits.retryIdsMax) {
    return 'tooMany';
  }
  return pickedCount === 1 ? null : 'pickOne';
}
