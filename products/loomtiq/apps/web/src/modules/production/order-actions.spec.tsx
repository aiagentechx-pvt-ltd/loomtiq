import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  productionFloorErrors,
  type AcceptDeviationCommand,
  type ProductionOrder,
  type ReverseOrderPostingCommand,
} from '@loomtiq/contracts';
import { OrderScreen, productionOrderSampleIds, type ProductionApi } from '@loomtiq/production/ui';
import {
  choose,
  expectNoViolations,
  productionApiWith,
  productionGrants,
  renderInKit,
  rowsOf,
  type,
} from './production-fixtures';

const { draft, released, inProgress } = productionOrderSampleIds;
const viewOnly = productionGrants('order', 'view');
const allGrants = [
  ...productionGrants('order', 'view', 'edit', 'approve', 'cancel'),
  ...productionGrants('dispensing', 'approve'),
];

interface ShownOrder {
  orderId?: string;
  status?: ProductionOrder['status'];
  grants?: typeof viewOnly;
  api?: Partial<ProductionApi>;
}

async function showOrder({ orderId = inProgress, status, grants = allGrants, api }: ShownOrder) {
  const memory = productionApiWith();
  const shown = renderInKit(
    <OrderScreen
      api={productionApiWith({
        order: async (id) => {
          const order = await memory.order(id);
          return order === null || status === undefined ? order : { ...order, status };
        },
        ...api,
      })}
      grants={grants}
      orderId={orderId}
      listHref="/production/orders"
      onCrumb={vi.fn()}
    />,
  );
  await screen.findByRole('table', { name: 'Status history' });
  return shown;
}

const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const openDialog = async (buttonName: string) => {
  press(buttonName);
  return screen.findByRole('dialog');
};
const confirmIn = (dialog: HTMLElement, name: string | RegExp) =>
  within(dialog).getByRole('button', { name });

const actionNames = ['Release', 'Complete', 'Close', 'Cancel order', 'Accept deviation', 'Reverse'];
const shownActions = () =>
  actionNames.filter((name) => screen.queryAllByRole('button', { name }).length > 0);

describe('what a person may do with an order', () => {
  it.each([
    ['draft', ['Release', 'Cancel order']],
    ['released', ['Cancel order', 'Accept deviation']],
    ['in_progress', ['Complete', 'Accept deviation', 'Reverse']],
    ['completed', ['Close', 'Reverse']],
    ['closed', []],
    ['cancelled', []],
  ] as const)(
    '#1523 TC3 offers on an order that is %s only what it takes',
    async (status, names) => {
      await showOrder({ orderId: status === 'draft' ? draft : inProgress, status });
      expect(shownActions()).toEqual(names);
    },
  );

  it.each([
    ['draft', 'approve', ['Release']],
    ['released', 'cancel', ['Cancel order']],
    ['in_progress', 'edit', ['Complete', 'Reverse']],
    ['completed', 'approve', ['Close']],
  ] as const)(
    '#1523 TC3 offers on an order that is %s only what the permission to %s allows',
    async (status, action, names) => {
      await showOrder({
        orderId: status === 'draft' ? draft : inProgress,
        status,
        grants: productionGrants('order', 'view', action),
      });
      expect(shownActions()).toEqual(names);
    },
  );

  it('#1523 TC3 offers nothing to a person who may only look', async () => {
    await showOrder({ grants: viewOnly });
    expect(shownActions()).toEqual([]);
  });

  it('#1523 TC3 completes an order once it is confirmed', async () => {
    const memory = productionApiWith();
    await showOrder({ api: memory });
    const dialog = await openDialog('Complete');
    fireEvent.click(confirmIn(dialog, 'Complete'));
    await waitFor(() => {
      expect(dialog).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Completed')).toBeInTheDocument();
    expect(shownActions()).toEqual(['Close', 'Reverse']);
  });

  it('#1523 TC3 cancels a released order with the chosen reason', async () => {
    const cancelOrder = vi.fn(productionApiWith().cancelOrder);
    await showOrder({ orderId: released, api: { cancelOrder } });
    const dialog = await openDialog('Cancel order');
    expect(confirmIn(dialog, 'Cancel order')).toBeDisabled();
    await choose(/Reason/, 'Material not available');
    fireEvent.click(confirmIn(dialog, 'Cancel order'));
    await waitFor(() => {
      expect(cancelOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: released,
          expectedVersion: 2,
          reasonCode: 'material_not_available',
        }),
      );
    });
  });
});

describe('accepting a deviation', () => {
  it('#1523 TC1 is offered only with the permission to approve, on a line it changes', async () => {
    await showOrder({ grants: [...viewOnly, ...productionGrants('dispensing', 'approve')] });
    const rows = within(screen.getByRole('table', { name: 'Materials' })).getAllByRole('row');
    const linesWithAction = rows
      .slice(1)
      .map((row) => within(row).queryByRole('button', { name: 'Accept deviation' }) !== null);
    // Line 1 is finished, and packing uses line 4.
    expect(linesWithAction).toEqual([false, true, true, false]);
  });

  it('#1523 TC1 needs a reason, then sends the limit in the base unit', async () => {
    const acceptDeviation = vi.fn(productionApiWith().acceptDeviation);
    await showOrder({ orderId: released, api: { acceptDeviation } });
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Accept deviation' })[0] ?? document.body,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Accept a deviation on line 1' });
    type(/New upper limit/, '172.5');
    expect(confirmIn(dialog, 'Accept deviation')).toBeDisabled();
    type(/Reason/, 'A wet batch');
    fireEvent.click(confirmIn(dialog, 'Accept deviation'));

    await waitFor(() => {
      expect(acceptDeviation).toHaveBeenCalledOnce();
    });
    const sent: AcceptDeviationCommand | undefined = acceptDeviation.mock.calls[0]?.[0];
    expect(sent?.limit).toEqual({ side: 'upper', quantity: { value: '172.5', unit: 'KGM' } });
    expect(sent?.reason).toBe('A wet batch');
  });

  it('#1523 TC1 says what to correct when the limit is no number', async () => {
    const acceptDeviation = vi.fn(productionApiWith().acceptDeviation);
    await showOrder({ orderId: released, api: { acceptDeviation } });
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Accept deviation' })[0] ?? document.body,
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText('Lower limit'));
    type(/New lower limit/, '1,5');
    type(/Reason/, 'A wet batch');
    fireEvent.click(confirmIn(dialog, 'Accept deviation'));

    expect(await within(dialog).findByText(/Enter the limit in digits/)).toBeInTheDocument();
    expect(acceptDeviation).not.toHaveBeenCalled();
  });
});

describe('the stock movements of an order', () => {
  it('lists what each one moved, and marks one that was reversed', async () => {
    await showOrder({ grants: viewOnly });
    expect(rowsOf(screen.getByRole('table', { name: 'Stock movements' }))).toEqual([
      'Used or made | 161.2 kg of POW-01 Fine powder, POW-L-0031, from MIX-A to PRODUCTION | Operator One | 22 Dec 2026, 06:00',
      'Used or made Reversed | 48.5 kg of LIQ-02 Carrier liquid, LIQ-L-0012, DRUM-07, from STORE-01 to PRODUCTION | Operator One | 22 Dec 2026, 07:30',
      'Reversal | 48.5 kg of LIQ-02 Carrier liquid, LIQ-L-0012, DRUM-07, from PRODUCTION to STORE-01 | Supervisor One | 22 Dec 2026, 08:00',
    ]);
  });

  it('#1523 TC2 reverses one only with a reason', async () => {
    const reversePosting = vi.fn(productionApiWith().reversePosting);
    await showOrder({ api: { reversePosting } });
    // One was reversed and one is the reversal, so only the first offers it.
    const dialog = await openDialog('Reverse');
    expect(confirmIn(dialog, 'Reverse')).toBeDisabled();
    await choose(/Reason/, 'Entered twice');
    fireEvent.click(confirmIn(dialog, 'Reverse'));

    await waitFor(() => {
      expect(reversePosting).toHaveBeenCalledOnce();
    });
    expect(reversePosting.mock.calls[0]?.[0]).toMatchObject({
      orderId: inProgress,
      reasonCode: 'entered_twice',
    });
  });

  it('#1523 TC4 says in words that the output waits for its inspection', async () => {
    const { code, message } = productionFloorErrors.outputUnderInspection;
    await showOrder({
      api: { reversePosting: () => Promise.resolve({ ok: false, failure: { code, message } }) },
    });
    const dialog = await openDialog('Reverse');
    await choose(/Reason/, 'Wrong quantity');
    fireEvent.click(confirmIn(dialog, 'Reverse'));
    expect(await within(dialog).findByText(message)).toBeInTheDocument();
  });

  it('#1523 TC5 sends the same command again after an answer that was lost', async () => {
    const sent: ReverseOrderPostingCommand[] = [];
    const reversePosting: ProductionApi['reversePosting'] = (command) => {
      sent.push(command);
      return Promise.reject(new Error('offline'));
    };
    await showOrder({ api: { reversePosting } });
    const dialog = await openDialog('Reverse');
    await choose(/Reason/, 'Wrong quantity');
    fireEvent.click(confirmIn(dialog, 'Reverse'));
    await within(dialog).findByRole('alert');
    fireEvent.click(confirmIn(dialog, /Reverse$/));

    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual(sent[0]);
    expect(within(dialog).getByRole('combobox')).toBeDisabled();
  });
});

describe('the order actions for everyone', () => {
  it('have no accessibility fault', async () => {
    const { container } = await showOrder({});
    await expectNoViolations(container);
  });

  it('have no accessibility fault in the dialog of a deviation', async () => {
    await showOrder({ orderId: released });
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Accept deviation' })[0] ?? document.body,
    );
    await expectNoViolations(await screen.findByRole('dialog'));
  });
});
