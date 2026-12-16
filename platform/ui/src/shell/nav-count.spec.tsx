import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ScreenMenu } from './layout/parts/side-list';
import { deriveNav } from './layout/nav-model';
import type { NavGroup } from './nav-types';
import { RailPart } from './layout/parts/rail';

const withCount: NavGroup[] = [
  {
    key: 'purchasing',
    labelKey: 'nav.purchasing',
    links: [{ key: 'inbound', labelKey: 'nav.purchasing.receipt', count: 8 }],
  },
];

afterEach(cleanup);

describe('navigation count badges', () => {
  it('#554 TC1 reads a screen link with count as name and waiting', () => {
    const nav = deriveNav(withCount, {}, 'inbound');
    render(
      <UiKitProvider>
        <ScreenMenu
          nav={nav}
          grouped={false}
          collapsed={false}
          selectedKey="inbound"
          onPick={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('menuitem', { name: 'Receiving, 8 waiting' })).toBeTruthy();
    expect(document.querySelector('.lq-nav-count-badge .ant-badge-count')).toBeTruthy();
  });

  it('#554 TC1 reads a folded screen link with count as name and waiting', () => {
    const nav = deriveNav(withCount, {}, 'inbound');
    render(
      <UiKitProvider>
        <ScreenMenu
          nav={nav}
          grouped={false}
          collapsed
          selectedKey="inbound"
          onPick={() => undefined}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('menuitem', { name: 'Receiving, 8 waiting' })).toBeTruthy();
  });

  it('#554 TC1 sums screen counts on the module rail icon', () => {
    render(
      <UiKitProvider>
        <RailPart
          nav={deriveNav(withCount, {}, 'inbound')}
          selectedKey="inbound"
          onPick={() => undefined}
          side="start"
          rail="icons"
          colour="teal"
          collapsed={false}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('button', { name: 'Warehouse · GRN, 8 waiting' })).toBeTruthy();
  });

  it('#554 TC1 sums screen counts on the labelled module rail', () => {
    render(
      <UiKitProvider>
        <RailPart
          nav={deriveNav(withCount, {}, 'inbound')}
          selectedKey="inbound"
          onPick={() => undefined}
          side="start"
          rail="labels"
          colour="teal"
          collapsed={false}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('button', { name: 'Warehouse · GRN, 8 waiting' })).toBeTruthy();
  });
});
