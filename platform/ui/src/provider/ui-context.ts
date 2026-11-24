import { createContext } from 'react';
import type { ColorScheme, Density } from '../theme/palette';

export interface UiKitContextValue {
  timeZone: string;
  colorScheme: ColorScheme;
  density: Density;
  /** False when the user asks for reduced motion. */
  motion: boolean;
  /** Internal: true inside a UiKitProvider, so a nested one inherits from it. */
  hasProvider: boolean;
}

export const UiKitContext = createContext<UiKitContextValue>({
  timeZone: 'UTC',
  colorScheme: 'light',
  density: 'compact',
  motion: true,
  hasProvider: false,
});
