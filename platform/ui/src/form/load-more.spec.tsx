import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { LoadMore, PagedLoadMore } from './load-more';

afterEach(cleanup);

describe('LoadMore', () => {
  it('UI-T01 TC1 shows Load more while a next page exists and calls back on click', async () => {
    const onLoadMore = vi.fn();
    render(
      <UiKitProvider>
        <LoadMore
          nextPageToken="20"
          isLoadingMore={false}
          hasFailed={false}
          onLoadMore={onLoadMore}
        />
      </UiKitProvider>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Load more' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('#703 TC1 shows an error with Retry after a failed request, and Retry calls back', async () => {
    const onLoadMore = vi.fn();
    render(
      <UiKitProvider>
        <LoadMore nextPageToken="20" isLoadingMore={false} hasFailed onLoadMore={onLoadMore} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('More rows could not be loaded');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('UI-T01 TC1 is hidden at a null token', () => {
    render(
      <UiKitProvider>
        <LoadMore
          nextPageToken={null}
          isLoadingMore={false}
          hasFailed={false}
          onLoadMore={vi.fn()}
        />
      </UiKitProvider>,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('#703 TC1 a paged list shows nothing until its first page, then the failed next page with Try again', () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <UiKitProvider>
        <PagedLoadMore state={{ kind: 'loading' }} onLoadMore={onLoadMore} />
      </UiKitProvider>,
    );
    expect(screen.queryByRole('button')).toBeNull();

    rerender(
      <UiKitProvider>
        <PagedLoadMore
          state={{
            kind: 'ready',
            rows: ['a'],
            nextPageToken: '1',
            isLoadingMore: false,
            hasLoadMoreFailed: true,
          }}
          onLoadMore={onLoadMore}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('More rows could not be loaded');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
