import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ActivityList } from './activity-list';

afterEach(cleanup);

describe('ActivityList', () => {
  it('#546 TC3 reads what then when in the branch time zone', () => {
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <ActivityList
          rows={[
            {
              key: '1',
              text: 'Scanned R-0074',
              actor: 'Ravi',
              at: '2026-11-24T04:22:00.000Z',
            },
          ]}
        />
      </UiKitProvider>,
    );

    const item = screen.getByRole('listitem');
    const textIndex = item.textContent?.indexOf('Scanned R-0074') ?? -1;
    const whenIndex = item.textContent?.indexOf('24 Nov 2026, 09:52') ?? -1;
    expect(textIndex).toBeGreaterThanOrEqual(0);
    expect(whenIndex).toBeGreaterThan(textIndex);
    expect(screen.getByText('24 Nov 2026, 09:52').tagName).toBe('TIME');
  });

  it('#546 TC3 shows the kit empty state with no rows', () => {
    render(
      <UiKitProvider>
        <ActivityList rows={[]} />
      </UiKitProvider>,
    );

    expect(screen.getByText('Nothing yet')).toBeTruthy();
  });

  it('#546 TC3 offers Load more while the caller has another page', async () => {
    const onLoadMore = vi.fn();
    render(
      <UiKitProvider>
        <ActivityList
          rows={[{ key: '1', text: 'Unloading resumed', at: '2026-11-24T04:00:00.000Z' }]}
          nextPageToken="20"
          onLoadMore={onLoadMore}
        />
      </UiKitProvider>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
