import type { CSSProperties } from 'react';
import type { SwatchTone } from './chart-legend';

export type ToneFill = 'soft' | 'strong';

/**
 * The one mapping from a tone to a filled square and its text, so a tile and its legend
 * swatch cannot drift apart. `soft` is a pale fill with strong text and a strong edge (the tone's -border is too pale for 3:1); `strong`
 * is a dark fill with surface text.
 */
export function toneFill(tone: SwatchTone, fill: ToneFill): CSSProperties {
  if (tone === 'neutral') {
    return fill === 'strong'
      ? {
          background: 'var(--lq-text-secondary)',
          color: 'var(--lq-surface)',
          borderColor: 'var(--lq-text-secondary)',
        }
      : {
          background: 'var(--lq-muted)',
          color: 'var(--lq-text-secondary)',
          borderColor: 'var(--lq-control-border)',
        };
  }
  return fill === 'strong'
    ? {
        background: `var(--lq-tone-${tone}-strong)`,
        color: 'var(--lq-surface)',
        borderColor: `var(--lq-tone-${tone}-strong)`,
      }
    : {
        background: `var(--lq-tone-${tone}-soft)`,
        color: `var(--lq-tone-${tone}-strong)`,
        borderColor: `var(--lq-tone-${tone}-strong)`,
      };
}
