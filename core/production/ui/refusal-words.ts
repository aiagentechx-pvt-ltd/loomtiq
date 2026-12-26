import { refusalSentence, type WriteFailureBody } from '@loomtiq/write/envelope';
import { en, type MessageKey, type useMessages } from '@loomtiq/ui/shell';

export type Translate = ReturnType<typeof useMessages>;

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(en, key);
}

/** The catalogue's words for a refused recipe command, or the server's when it has none. */
export function recipeRefusalWords(failure: WriteFailureBody, t: Translate): string {
  const key = `production.recipe.refused.${failure.code}`;
  return isMessageKey(key) ? t(key) : refusalSentence(failure);
}
