import { createContext, useContext, type ReactNode } from 'react';
import { translate } from '@loomtiq/i18n';
import { chromeSet, floorDensity, loomtiqTheme } from '@loomtiq/tokens';

const mobileUi = {
  colours: loomtiqTheme.light,
  /** The floor header: the teal chrome set, as AUTH-Floor draws it. */
  chrome: chromeSet('teal', 'light'),
  density: floorDensity,
  t: translate,
};

export type MobileUi = typeof mobileUi;

const MobileUiContext = createContext<MobileUi | null>(null);

/** Gives the field app's colours, floor density and words to the kit's parts. */
export function MobileUiProvider({ children }: { children: ReactNode }) {
  return <MobileUiContext.Provider value={mobileUi}>{children}</MobileUiContext.Provider>;
}

export function useMobileUi(): MobileUi {
  const value = useContext(MobileUiContext);
  if (value === null) {
    throw new Error('useMobileUi was called outside MobileUiProvider');
  }
  return value;
}
