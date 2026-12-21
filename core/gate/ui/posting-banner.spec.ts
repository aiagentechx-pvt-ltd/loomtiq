// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PostingBanner, type PostingBannerProps, type PostingIssue } from './posting-banner';

afterEach(cleanup);

const issue: PostingIssue = {
  vehicleRef: 'TRK-2210',
  reason: 'The connected system sign-in timed out',
  failedAt: '2026-12-19T07:44:00.000Z',
};

function renderBanner(props: PostingBannerProps, scheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: scheme,
      children: createElement(PostingBanner, props),
    }),
  );
}

describe('posting banner', () => {
  it('#725 TC7 draws no alert and no status when the list of issues is empty', () => {
    renderBanner({ postingIssues: [] });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('#725 TC9 names the vehicle in an error alert and calls retry once', () => {
    const onRetryPosting = vi.fn();
    renderBanner({ postingIssues: [issue], onRetryPosting });
    const alertText = screen.getByRole('alert').textContent;
    expect(alertText).toContain('TRK-2210');
    expect(alertText).toContain('07:44');
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(onRetryPosting).toHaveBeenCalledTimes(1);
    expect(onRetryPosting).toHaveBeenCalledWith(issue);
  });

  it.each(['light', 'dark'] as const)('#725 TC11 has no axe violations in %s', async (scheme) => {
    const { container } = renderBanner({ postingIssues: [issue], onRetryPosting: vi.fn() }, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
