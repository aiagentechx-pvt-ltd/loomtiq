import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DisabledReason } from './disabled-reason';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('DisabledReason', () => {
  it('#547 TC2 ties the disabled button to visible reason text with aria-describedby', () => {
    wrap(
      <DisabledReason reason="Issue gate pass needs every check done.">
        {'Issue gate pass'}
      </DisabledReason>,
    );

    const button = screen.getByRole('button', { name: 'Issue gate pass' });
    expect(button).toBeDisabled();
    const reasonId = button.getAttribute('aria-describedby');
    expect(reasonId).toBeTruthy();

    const reason = document.getElementById(reasonId ?? '');
    expect(reason).toBeTruthy();
    expect(reason).toHaveTextContent('Issue gate pass needs every check done.');
    expect(reason?.classList.contains('lq-disabled-reason-text')).toBe(true);
  });
});
