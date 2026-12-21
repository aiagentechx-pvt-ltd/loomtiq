import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { StepDots } from './step-dots';

afterEach(cleanup);

const draw = (current: number, total: number, scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <StepDots current={current} total={total} />
    </UiKitProvider>,
  );

describe('StepDots', () => {
  it('#552 TC3 reads Step n of m', () => {
    draw(2, 3);

    const phrase = screen.getByText('Step 2 of 3');
    expect(phrase).toBeVisible();
    expect(phrase).not.toHaveAttribute('aria-hidden', 'true');
  });

  it('#552 TC3 hides only the dot bars from the accessibility tree', () => {
    draw(2, 3);

    const row = screen.getByText('Step 2 of 3').parentElement;
    expect(row?.querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });

  it.each(['light', 'dark'] as const)('has no axe violations in %s', async (scheme) => {
    const { container } = draw(3, 3, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
