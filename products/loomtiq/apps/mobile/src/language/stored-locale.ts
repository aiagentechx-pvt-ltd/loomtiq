import * as SecureStore from 'expo-secure-store';
import { availableLocales } from '@loomtiq/i18n';

const LOCALE_KEY = 'language.locale';

/** The language this device last chose, or undefined when none was kept, it is no longer offered, or the store cannot be read. */
export async function readStoredLocale(): Promise<string | undefined> {
  try {
    const code = await SecureStore.getItemAsync(LOCALE_KEY);
    return availableLocales.find((locale) => locale.code === code)?.code;
  } catch {
    return undefined;
  }
}

export async function storeLocale(localeCode: string): Promise<void> {
  await SecureStore.setItemAsync(LOCALE_KEY, localeCode);
}
