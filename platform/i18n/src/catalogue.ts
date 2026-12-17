import type { MessageKey } from './en';

/** A translated catalogue. A key left out falls back to English, a key English lacks fails typecheck. */
export type Catalogue = Partial<Record<MessageKey, string>>;
