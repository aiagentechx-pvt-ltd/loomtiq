import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewToggle } from './controls';
import { CountTabs, RowMenu } from './list-chrome';

afterEach(cleanup);

describe('list views', () => {
  it('names each count tab with its count, and reports the tab chosen', () => {
    const onChange = vi.fn();
    render(
      <CountTabs
        aria-label="Access"
        items={[
          { key: 'all', label: 'All', count: 312 },
          { key: 'blocked', label: 'Blocked', count: 1 },
        ]}
        active="all"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('tab', { name: 'All 312' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Blocked 1' }));
    expect(onChange).toHaveBeenCalledWith('blocked');
  });

  it('draws no count while a count is unknown, never 0', () => {
    const { container } = render(
      <CountTabs
        aria-label="Access"
        items={[
          { key: 'all', label: 'All', count: null },
          { key: 'blocked', label: 'Blocked', count: 0 },
        ]}
        active="all"
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole('tab', { name: 'All' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Blocked 0' })).toBeTruthy();
    expect(container.querySelectorAll('.lq-count')).toHaveLength(1);
  });

  it('switches between views, with one always chosen', () => {
    const onChange = vi.fn();
    render(
      <ViewToggle
        aria-label="Show as"
        items={[
          { key: 'table', label: 'Table', icon: 'rows' },
          { key: 'cards', label: 'Cards', icon: 'cards' },
        ]}
        value="table"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('radio', { name: /Table/ })).toBeChecked();
    fireEvent.click(screen.getByText('Cards'));
    expect(onChange).toHaveBeenCalledWith('cards');
  });

  it('opens a named row menu and runs the item, and draws nothing with no item', async () => {
    const onClick = vi.fn();
    const { container, rerender } = render(
      <RowMenu
        label="Row actions for Priya Nair"
        items={[{ key: 'deactivate', label: 'Deactivate', onClick }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Row actions for Priya Nair' }));
    fireEvent.click(await screen.findByText('Deactivate'));
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<RowMenu label="Row actions" items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
