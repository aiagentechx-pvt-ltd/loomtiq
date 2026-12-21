import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Checklist } from './checklist';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('Checklist', () => {
  it('#547 TC1 draws a shape and a state word on every row', () => {
    wrap(
      <Checklist
        rows={[
          { key: 'seal', label: 'Seal recorded', state: 'done' },
          {
            key: 'weight',
            label: 'Weighbridge within tolerance',
            state: 'warning',
            detail: '+0.4% over empty weight',
          },
          { key: 'photo', label: 'Driver ID photo', state: 'pending' },
        ]}
      />,
    );

    const list = screen.getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);

    const doneRow = within(list).getByText('Seal recorded').closest('li');
    expect(doneRow).toHaveTextContent('Done');
    expect(doneRow?.querySelector('.lq-checklist-marker[data-state="done"]')).toBeTruthy();
    expect(doneRow?.querySelector('.lq-checklist-status')).toBeNull();

    const warningRow = within(list).getByText('Weighbridge within tolerance').closest('li');
    expect(warningRow).toHaveTextContent('Warning');
    expect(warningRow).toHaveTextContent('+0.4% over empty weight');
    expect(warningRow?.querySelector('.lq-checklist-marker[data-state="warning"]')).toBeTruthy();

    const pendingRow = within(list).getByText('Driver ID photo').closest('li');
    expect(pendingRow).toHaveTextContent('Pending');
    expect(pendingRow?.querySelector('.lq-checklist-marker[data-state="pending"]')).toBeTruthy();
  });
});
