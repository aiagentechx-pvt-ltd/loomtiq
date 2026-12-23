import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../../../provider/ui-provider';
import { shellMetrics } from '../../../theme/shell-metrics';
import type { NavGroup } from '../../nav-types';
import { deriveNav } from '../nav-model';
import { RailPart } from './rail';

const groups: NavGroup[] = [
  { key: 'sales', labelKey: 'nav.sales', links: [{ key: 'orders', labelKey: 'nav.sales.orders' }] },
];

function rail(mode: 'labels' | 'icons') {
  render(
    <UiKitProvider>
      <RailPart
        nav={deriveNav(groups, {}, 'orders')}
        selectedKey="orders"
        onPick={() => undefined}
        side="start"
        rail={mode}
        colour="ink"
        collapsed={false}
      />
    </UiKitProvider>,
  );
  return screen.getByRole('navigation');
}

afterEach(cleanup);

describe('the module rail width', () => {
  it('grows to its widest label, from the board measure up to a cap', () => {
    const style = rail('labels').style;
    expect(style.width).toBe('max-content');
    expect(style.minWidth).toBe(`${shellMetrics.railWidth}px`);
    expect(style.maxWidth).toBe(`${shellMetrics.railMaxWidth}px`);
  });

  it('breaks a label too long for the cap instead of clipping it', () => {
    rail('labels');
    const label = document.querySelector<HTMLElement>('.lq-frame-rail-label');
    expect(label?.style.overflowWrap).toBe('anywhere');
  });

  it('#771 TC3 draws a module label at the label weight, also on a page-themed rail', () => {
    rail('labels');
    const label = document.querySelector<HTMLElement>('.lq-frame-rail-label');
    expect(label?.style.fontWeight).toBe('var(--lq-font-weight-label)');
  });

  it('keeps the icons rail at its fixed width', () => {
    const style = rail('icons').style;
    expect(style.width).toBe(`${shellMetrics.railIconsWidth}px`);
    expect(style.maxWidth).toBe('');
  });
});
