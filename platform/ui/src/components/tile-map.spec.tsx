import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { TileMap, type TileMapTile } from './tile-map';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

const legend = [
  { label: 'Empty', swatch: { tone: 'neutral' as const } },
  { label: 'Partly used', swatch: { tone: 'blue' as const } },
];

const tiles: readonly TileMapTile[] = [
  { key: 'a', label: '01', caption: 'empty', tone: 'neutral' },
  { key: 'b', label: '02', caption: '40%', tone: 'blue' },
  { key: 'c', label: '03', caption: 'chosen', tone: 'teal', solid: true, marked: true },
  { key: 'd', label: '04', caption: 'full', tone: 'indigo', solid: true },
  { key: 'e', label: '05', caption: 'count', tone: 'amber' },
  { key: 'f', label: '06', caption: 'full', tone: 'neutral', solid: true },
];

describe('TileMap', () => {
  it('KIT-11 TC1 colours every tile from --lq-* variables and no raw colour', () => {
    wrap(<TileMap aria-label="Row F" tiles={tiles} legend={legend} />);
    const items = within(screen.getByRole('list', { name: 'Row F' })).getAllByRole('listitem');
    expect(items).toHaveLength(6);
    for (const item of items) {
      const style = item.getAttribute('style') ?? '';
      expect(style).toMatch(/background: var\(--lq-[a-z-]+\)/);
      expect(style).not.toMatch(/#[0-9a-f]{3,8}|rgb/i);
    }
    expect(items[1]?.getAttribute('style')).toContain('var(--lq-tone-blue-soft)');
    expect(items[2]?.getAttribute('style')).toContain('var(--lq-tone-teal-strong)');
    expect(items[5]?.getAttribute('style')).toContain('background: var(--lq-text-secondary)');
  });

  it('KIT-11 TC2 names a marked tile as marked and flags it for the outline rule', () => {
    wrap(<TileMap aria-label="Row F" tiles={tiles} legend={legend} />);
    const items = screen.getAllByRole('listitem');
    const marked = items.filter((item) => item.hasAttribute('data-marked'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toHaveTextContent('03chosenmarked');
    expect(within(marked[0] as HTMLElement).getByText('marked')).toHaveClass('lq-sr-only');
    expect(items[1]).not.toHaveTextContent('marked');
  });

  it('KIT-11 TC3 shows the caption word on every tile and 5 columns by default', () => {
    wrap(<TileMap aria-label="Row F" tiles={tiles} legend={legend} />);
    const grid = screen.getByRole('list', { name: 'Row F' });
    for (const tile of tiles) {
      expect(screen.getAllByText(tile.caption).length).toBeGreaterThan(0);
    }
    expect(grid.getAttribute('style')).toContain('repeat(5, minmax(0, 1fr))');
  });

  it('KIT-11 TC3 takes the number of columns', () => {
    wrap(<TileMap aria-label="Row F" tiles={tiles} columns={3} legend={legend} />);
    expect(screen.getByRole('list', { name: 'Row F' }).getAttribute('style')).toContain(
      'repeat(3, minmax(0, 1fr))',
    );
  });

  it('KIT-11 TC5 shows the legend when there are no tiles', () => {
    wrap(<TileMap aria-label="Row F" tiles={[]} legend={legend} />);
    expect(screen.queryByRole('list', { name: 'Row F' })).toBeNull();
    const shown = screen.getByRole('list', { name: 'Legend' });
    expect(shown).toHaveTextContent('Empty');
    expect(shown).toHaveTextContent('Partly used');
  });
});
