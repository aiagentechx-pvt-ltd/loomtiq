import { en, type MessageKey, type useMessages } from '@loomtiq/ui/shell';

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(en, key);
}

/** The catalogue text of a refusal's code, or null for a code the catalogue does not have. */
export function purchasingErrorKey(code: string): MessageKey | null {
  const key = `purchasing.error.${code}`;
  return isMessageKey(key) ? key : null;
}

/** A refusal in the catalogue's words; the server's own message when it adds the values, or for an unknown code. */
export function purchasingErrorText(
  refusal: { code: string; message: string },
  t: ReturnType<typeof useMessages>,
): string {
  const key = purchasingErrorKey(refusal.code);
  if (key === null) {
    return refusal.message;
  }
  const words = t(key);
  return refusal.message.startsWith(words) ? refusal.message : words;
}
