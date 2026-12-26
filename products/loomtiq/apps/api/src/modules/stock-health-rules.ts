import { stockHealthPackSchema, type StockHealthRules } from '@loomtiq/inventory';
import { DEFAULT_EDITION } from './edition';
import { englishText, readEnglishMessages, readPackTopic } from './pack-source';

/**
 * Reads the pack's age bands, its limit for old stock and its idle days, with the words of the bands
 * in English. A pack without the file has none: stock then has no bands.
 */
export function loadStockHealthRules(
  packRoot: string = DEFAULT_EDITION.industry.root,
): StockHealthRules | undefined {
  const pack = readPackTopic(
    packRoot,
    { folder: 'inventory', fileName: 'stock-health.json' },
    stockHealthPackSchema,
  );
  if (!pack) {
    return undefined;
  }
  const messages = readEnglishMessages(packRoot);
  return {
    ageBands: pack.ageBands.map(({ messageKey, firstDay, lastDay }) => ({
      label: englishText(messages, messageKey, 'age band'),
      firstDay,
      lastDay: lastDay ?? null,
    })),
    oldAfterDays: pack.oldAfterDays ?? null,
    idleDayChoices: pack.idleDayChoices,
  };
}
