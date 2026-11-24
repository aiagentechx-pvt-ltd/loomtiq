import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { LoadingState } from './states';

afterEach(cleanup);

const wrap = (node: React.ReactNode) => render(<UiKitProvider>{node}</UiKitProvider>);

describe('LoadingState', () => {
  it('names the wait for screen readers only and hides the drawing', () => {
    const { container } = wrap(<LoadingState />);
    const word = screen.getByText('Loading');
    expect(word.className).toContain('lq-sr-only');
    expect(word.closest('[aria-busy="true"]')).not.toBeNull();
    expect(container.querySelector('.lq-loading-art')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws a header and the asked number of rows for a table', () => {
    const { container } = wrap(<LoadingState variant="table" rows={4} />);
    expect(container.querySelectorAll('.lq-table-skeleton-head')).toHaveLength(1);
    expect(container.querySelectorAll('.lq-table-skeleton-row')).toHaveLength(5);
  });
});
