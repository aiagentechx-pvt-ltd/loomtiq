import {
  discrepancyKinds,
  keepOpenDisposition,
  quantitySchema,
  type GoodsReceiptLine,
} from '@loomtiq/contracts';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import type { MessageKey, translate } from '@loomtiq/ui/shell';
import { z } from 'zod';

type RecordedDiscrepancy = GoodsReceiptLine['discrepancies'][number];
type Translate = typeof translate;

export const kindWords = {
  short: 'purchasing.receiving.kind.short',
  excess: 'purchasing.receiving.kind.excess',
  damaged: 'purchasing.receiving.kind.damaged',
  wrong_item: 'purchasing.receiving.kind.wrong_item',
} as const satisfies Record<RecordedDiscrepancy['kind'], MessageKey>;

const dispositionWords = new Map<string, MessageKey>([
  ['accept', 'purchasing.receiving.disposition.accept'],
  ['return', 'purchasing.receiving.disposition.return'],
  ['claim', 'purchasing.receiving.disposition.claim'],
  ['inspect', 'purchasing.receiving.disposition.inspect'],
  [keepOpenDisposition, 'purchasing.receiving.disposition.keep_open'],
]);

/** The word of a decision, or its key when a newer server sends one this screen has no word for. */
function dispositionText(disposition: string, t: Translate): string {
  const word = dispositionWords.get(disposition);
  return word === undefined ? disposition : t(word);
}

/** A discrepancy as the page names it: its kind, quantity and decision. */
export function discrepancyText(
  {
    kind,
    quantity,
    disposition,
  }: Pick<RecordedDiscrepancy, 'kind' | 'quantity'> & { disposition: string },
  t: Translate,
): string {
  return `${t(kindWords[kind])} · ${quantityText(quantity)} · ${dispositionText(disposition, t)}`;
}

/** What the server keeps of discrepancies that a save removed or changed: `AuditedRemoval` in domain/removed-discrepancies.ts. */
const removedDiscrepanciesSchema = z.array(
  z.object({
    orderNumber: z.string().nullable(),
    orderLineNumber: z.number().nullable(),
    kind: z.enum(discrepancyKinds),
    quantity: quantitySchema,
    reasonCode: z.string(),
    disposition: z.string(),
  }),
);

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Not every stored value is JSON. The caller shows such a text as it is.
    return null;
  }
}

/** The removed or changed discrepancies of one save in words, or the stored text when it has another form. */
export function removedDiscrepanciesText(stored: string, t: Translate): string {
  const parsed = removedDiscrepanciesSchema.safeParse(parsedJson(stored));
  if (!parsed.success) return stored;
  return parsed.data
    .map((entry) =>
      t('purchasing.history.removedDiscrepancy', {
        order: textOrDash(entry.orderNumber),
        line: textOrDash(entry.orderLineNumber?.toString()),
        discrepancy: discrepancyText(entry, t),
        reason: entry.reasonCode,
      }),
    )
    .join('; ');
}
