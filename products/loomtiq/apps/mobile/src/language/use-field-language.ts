import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { fieldFonts } from './field-fonts';
import { readStoredLocale, storeLocale } from './stored-locale';

type FieldLanguage =
  | { ready: false }
  | { ready: true; initialLocale: string | undefined; keepLocale: (localeCode: string) => void };

/**
 * Loads the fonts and the language this device kept. Until both are known the app draws nothing,
 * so a first frame never shows the wrong font or language.
 */
export function useFieldLanguage(): FieldLanguage {
  const [fontsLoaded, fontError] = useFonts(fieldFonts);
  const [storedLocale, setStoredLocale] = useState<{ read: boolean; code?: string }>({
    read: false,
  });

  useEffect(() => {
    readStoredLocale().then((code) => setStoredLocale({ read: true, code }));
  }, []);

  // A font that fails to load must not leave the screen blank: the system font draws instead.
  const fontsSettled = fontsLoaded || fontError !== null;
  if (!fontsSettled || !storedLocale.read) {
    return { ready: false };
  }
  return { ready: true, initialLocale: storedLocale.code, keepLocale };
}

function keepLocale(localeCode: string): void {
  // The choice still holds until the app closes if the device cannot save it.
  storeLocale(localeCode).catch(() => undefined);
}
