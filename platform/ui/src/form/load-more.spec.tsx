import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { LoadMore } from './load-more';

afterEach(cleanup);

describe('LoadMore', () => {
  it('UI-T01 TC1 shows Load more while a next page exists and calls back on click', async () => {
    const onLoadMore = vi.fn();
    render(
      <UiKitProvider>
        <LoadMore nextPageToken="20" isLoadingMore={false} onLoadMore={onLoadMore} />
      </UiKitProvider>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Load more' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('UI-T01 TC1 is hidden at a null token', () => {
    render(
      <UiKitProvider>
        <LoadMore nextPageToken={null} isLoadingMore={false} onLoadMore={vi.fn()} />
      </UiKitProvider>,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
