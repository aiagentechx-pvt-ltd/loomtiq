import {
  holdReasonsPackSchema,
  type HoldReasonsPack,
  type InventoryHttpPorts,
} from '@loomtiq/inventory';
import { englishText, readEnglishMessages, readPackTopic } from './pack-source';

/** Each hold reason's words in English by its code; a reason with no words in the pack stops the start. */
function loadHoldReasonLabels(
  { reasons }: HoldReasonsPack,
  packRoot: string,
): Readonly<Record<string, string>> {
  const messages = readEnglishMessages(packRoot);
  return Object.fromEntries(
    reasons.map((reason) => [reason.code, englishText(messages, reason.messageKey, 'hold reason')]),
  );
}

/** The hold reasons of the pack with their words, read once at start; no ports without the topic. */
export function holdReasonPorts(
  packRoot: string,
): Pick<InventoryHttpPorts, 'holdReasons' | 'holdReasonLabels'> {
  const holdReasons = readPackTopic(
    packRoot,
    { folder: 'inventory', fileName: 'hold-reasons.json' },
    holdReasonsPackSchema,
  );
  if (!holdReasons) {
    return {};
  }
  const holdReasonLabels = loadHoldReasonLabels(holdReasons, packRoot);
  return { holdReasons: () => holdReasons, holdReasonLabels: () => holdReasonLabels };
}
