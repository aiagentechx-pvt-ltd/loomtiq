import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ActionBar } from './action-bar';
import { Button } from './controls';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const focusCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../theme/focus.css'),
  'utf8',
);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('ActionBar', () => {
  it('KIT-14 TC1 puts the start actions and the end actions in two slots of one sticky bar', () => {
    const { container } = wrap(
      <ActionBar start={<Button>{'Reject'}</Button>}>
        <Button primary>{'Gate in'}</Button>
      </ActionBar>,
    );
    const bar = container.querySelector('.lq-sticky-actions.lq-sticky-actions-split');
    expect(bar).not.toBeNull();
    const slots = bar?.querySelectorAll(':scope > .lq-action-bar-slot') ?? [];
    expect(slots).toHaveLength(2);
    expect(slots[0]).toContainElement(screen.getByRole('button', { name: 'Reject' }));
    expect(slots[1]).toContainElement(screen.getByRole('button', { name: 'Gate in' }));
  });

  it('KIT-14 TC1 wraps the bar and each slot on a narrow width and keeps the ends apart', () => {
    expect(focusCss).toMatch(
      /\.lq-sticky-actions\.lq-sticky-actions-split \{[^}]*flex-wrap: wrap;[^}]*justify-content: space-between;/,
    );
    expect(focusCss).toMatch(/\.lq-action-bar-slot \{[^}]*flex-wrap: wrap;/);
  });
});
