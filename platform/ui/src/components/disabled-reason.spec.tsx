import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DisabledReason } from './disabled-reason';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const focusCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../theme/focus.css'),
  'utf8',
);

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

  it('KIT-14 TC3 marks a danger reason so the disabled button keeps its danger look', () => {
    const { container } = wrap(
      <DisabledReason danger reason="Rejecting cannot be recorded yet.">
        {'Reject vehicle'}
      </DisabledReason>,
    );
    expect(container.querySelector('.lq-disabled-reason.lq-disabled-reason-danger')).not.toBeNull();
    const button = screen.getByRole('button', { name: 'Reject vehicle' });
    expect(button).toBeDisabled();
    expect(button).toHaveClass('ant-btn-dangerous');
    expect(
      document.getElementById(button.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent('Rejecting cannot be recorded yet.');
  });

  it('KIT-14 TC3 draws a disabled danger button in the danger colour, dashed, after the grey rule', () => {
    const grey = focusCss.indexOf('.lq-root .lq-disabled-reason button.ant-btn:disabled {');
    const danger =
      /\.lq-root \.lq-disabled-reason-danger button\.ant-btn:disabled \{([^}]*)\}/.exec(focusCss);
    expect(grey).toBeGreaterThanOrEqual(0);
    expect(danger).not.toBeNull();
    expect(danger?.index).toBeGreaterThan(grey);
    const body = danger?.[1] ?? '';
    expect(body).toContain('color: var(--lq-negative)');
    expect(body).toContain('border-color: var(--lq-negative)');
    expect(body).not.toContain('--lq-disabled');
  });
});
