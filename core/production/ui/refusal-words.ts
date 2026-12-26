import { refusalSentence, WriteErrorCode, type WriteFailureBody } from '@loomtiq/write/envelope';
import { en, type MessageKey, type useMessages } from '@loomtiq/ui/shell';

export type Translate = ReturnType<typeof useMessages>;

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(en, key);
}

/** The catalogue's words for a refused command, or the server's when it has none. */
export function refusalWords(failure: WriteFailureBody, t: Translate): string {
  if (failure.code === WriteErrorCode.conflict) {
    return t('production.refused.changed');
  }
  // An order's refusal has no words of its own in the catalogue: the server's say it.
  const key = `production.recipe.refused.${failure.code}`;
  return isMessageKey(key) ? t(key) : refusalSentence(failure);
}
