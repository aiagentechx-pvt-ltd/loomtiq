import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StatusChip } from './controls';
import { StatusRows } from './status-rows';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('StatusRows', () => {
  it('#545 TC1 lays out label and StatusChip rows as a list', () => {
    wrap(
      <StatusRows
        rows={[
          {
            key: 'grn',
            label: 'Receipt posted to ledger',
            detail: 'Retries 3× · alerts IT',
            chip: <StatusChip tone="neutral">Queued</StatusChip>,
          },
          {
            key: 'inspector',
            label: 'Inspector — Priya M',
            chip: <StatusChip tone="success">Submitted</StatusChip>,
          },
        ]}
      />,
    );

    const list = screen.getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Receipt posted to ledger');
    expect(items[0]).toHaveTextContent('Retries 3× · alerts IT');
    expect(items[0]).toHaveTextContent('Queued');
    expect(items[1]).toHaveTextContent('Inspector — Priya M');
    expect(items[1]).toHaveTextContent('Submitted');
    expect(list.querySelector('.lq-status-rows-chip')).toBeTruthy();
  });
});
