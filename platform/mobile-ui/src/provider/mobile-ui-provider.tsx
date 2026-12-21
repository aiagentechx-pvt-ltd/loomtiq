import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { TextStyle } from 'react-native';
import { translate, type MessageKey, type MessageValues } from '@loomtiq/i18n';
import { chromeSet, floorDensity, loomtiqTheme } from '@loomtiq/tokens';
import { fontFamilyFor } from './font-family';

const DEFAULT_LOCALE = 'en';

const kitLook = {
  colours: loomtiqTheme.light,
  /** The floor header: the teal chrome set, as AUTH-Floor draws it. */
  chrome: chromeSet('teal', 'light'),
  density: floorDensity,
};

export interface MobileUi {
  colours: typeof kitLook.colours;
  chrome: typeof kitLook.chrome;
  density: typeof kitLook.density;
  /** The language the words and the font follow. */
  locale: string;
  setLocale: (localeCode: string) => void;
  t: (key: MessageKey, values?: MessageValues) => string;
  /** The loaded font face for the chosen language at a style's weight. */
  fontFamily: (weight: TextStyle['fontWeight']) => string;
}

const MobileUiContext = createContext<MobileUi | null>(null);

export interface MobileUiProviderProps {
  children: ReactNode;
  /** The language the device last chose; English when none. */
  initialLocale?: string;
  /** Called when a person picks a language, so the app can keep the choice on the device. */
  onLocaleChange?: (localeCode: string) => void;
}

/** Gives the field app's colours, floor density, words and font to the kit's parts. */
export function MobileUiProvider({
  children,
  initialLocale = DEFAULT_LOCALE,
  onLocaleChange,
}: MobileUiProviderProps) {
  const [locale, setChosenLocale] = useState(initialLocale);

  const value = useMemo<MobileUi>(
    () => ({
      ...kitLook,
      locale,
      setLocale: (localeCode) => {
        setChosenLocale(localeCode);
        onLocaleChange?.(localeCode);
      },
      t: (key, values) => translate(key, values, locale),
      fontFamily: (weight) => fontFamilyFor(locale, weight),
    }),
    [locale, onLocaleChange],
  );

  return <MobileUiContext.Provider value={value}>{children}</MobileUiContext.Provider>;
}

export function useMobileUi(): MobileUi {
  const value = useContext(MobileUiContext);
  if (value === null) {
    throw new Error('useMobileUi was called outside MobileUiProvider');
  }
  return value;
}
