export interface AvailableLocale {
  code: string;
  /** The language's own name, as its speakers write it. */
  nativeName: string;
}

/** The languages that have a catalogue. A language joins this list when its catalogue does. */
export const availableLocales: readonly AvailableLocale[] = [{ code: 'en', nativeName: 'English' }];
