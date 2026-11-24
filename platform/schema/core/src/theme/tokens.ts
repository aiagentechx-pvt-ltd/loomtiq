/**
 * Colour, radius, spacing and font come from antd tokens through `ConfigProvider`. The renderers
 * define no private palette variables. `unsupportedTokenIn` names the first one that a
 * stylesheet still uses.
 */
export function unsupportedTokenIn(css: string): string | undefined {
  for (const token of UNSUPPORTED_THEME_TOKENS) {
    if (css.includes(token)) return token
  }
  return undefined
}

/** Private palette variable names that no stylesheet may define or set on :root. */
export const UNSUPPORTED_THEME_TOKENS = [
  '--lmtq-bg',
  '--lmtq-surface',
  '--lmtq-surface-alt',
  '--lmtq-border',
  '--lmtq-text',
  '--lmtq-text-muted',
  '--lmtq-accent',
  '--lmtq-accent-text',
  '--lmtq-focus-ring',
  '--lmtq-danger',
  '--lmtq-warning',
  '--lmtq-success',
  '--lmtq-row-hover',
  '--lmtq-row-selected',
  '--lmtq-header-bg',
  '--lmtq-tone-indigo-bg',
  '--lmtq-tone-indigo-fg',
  '--lmtq-tone-green-bg',
  '--lmtq-tone-green-fg',
  '--lmtq-tone-red-bg',
  '--lmtq-tone-red-fg',
  '--lmtq-tone-amber-bg',
  '--lmtq-tone-amber-fg',
  '--lmtq-tone-blue-bg',
  '--lmtq-tone-blue-fg',
  '--lmtq-tone-purple-bg',
  '--lmtq-tone-purple-fg',
  '--lmtq-tone-teal-bg',
  '--lmtq-tone-teal-fg',
  '--lmtq-tone-rose-bg',
  '--lmtq-tone-rose-fg',
  '--lmtq-tone-neutral-bg',
  '--lmtq-tone-neutral-fg',
  '--lmtq-confidence-low',
  '--lmtq-confidence-mid',
  '--lmtq-confidence-high',
  '--lmtq-radius',
  '--lmtq-space-1',
  '--lmtq-space-2',
  '--lmtq-space-3',
  '--lmtq-space-4',
  '--lmtq-font',
  '--lmtq-font-mono',
  '--lmtq-font-size-sm',
  '--lmtq-font-size-md',
  '--lmtq-row-height',
] as const
