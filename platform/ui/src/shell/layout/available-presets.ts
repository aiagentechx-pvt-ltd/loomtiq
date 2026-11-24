import { layoutPresets } from './config';
import { isAvailable, navLayouts } from './nav-layouts';
import { navParts } from './parts';

/** The presets whose layout row can be drawn with the parts built so far. */
export const availablePresets = layoutPresets.filter((preset) =>
  navLayouts.some((row) => row.id === preset.patch.nav && isAvailable(row, navParts)),
);
