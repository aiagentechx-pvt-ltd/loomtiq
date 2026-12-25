// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  BranchPostingsBanner,
  PostingBanner,
  type BranchPostingsBannerProps,
  type BranchPostings,
  type PostingBannerProps,
  type PostingIssue,
} from './posting-banner';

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

function renderBranchBanner(props: BranchPostingsBannerProps, scheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: scheme,
      children: createElement(BranchPostingsBanner, props),
    }),
  );
}

function ready(failed: number, pending: number): BranchPostings {
  return { kind: 'ready', backlog: { failed, pending } };
}

describe('branch postings banner', () => {
  it('#1755 TC1 shows the failed postings as an error and opens the runs', () => {
    const onOpenPostings = vi.fn();
    renderBranchBanner({ postings: ready(2, 5), onOpenPostings });

    expect(screen.getByRole('alert').textContent).toContain('2 failed, 5 waiting');
    fireEvent.click(screen.getByRole('button', { name: 'Open runs' }));
    expect(onOpenPostings).toHaveBeenCalledTimes(1);
  });

  it('#1755 TC1 shows postings that only wait as a note, not an error', () => {
    renderBranchBanner({ postings: ready(0, 4) });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('0 failed, 4 waiting');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each<[string, BranchPostings]>([
    ['all is posted', ready(0, 0)],
    ['nothing is connected', { kind: 'not_connected' }],
    ['the person has no access', { kind: 'no_access' }],
    ['the figures load', { kind: 'loading' }],
  ])('#1755 TC2 stays quiet when %s', (_case, postings) => {
    renderBranchBanner({ postings, onOpenPostings: vi.fn() });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('#1755 TC1 says when the figures could not be read and tries again', () => {
    const onRetry = vi.fn();
    renderBranchBanner({ postings: { kind: 'failed', onRetry } });

    expect(screen.getByRole('status').textContent).toContain('could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it.each(['light', 'dark'] as const)('#1755 TC1 has no axe violations in %s', async (scheme) => {
    const { container } = renderBranchBanner(
      { postings: ready(2, 5), onOpenPostings: vi.fn() },
      scheme,
    );
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});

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
