import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  productionFloorErrors,
  type FinishLineCommand,
  type ProductionOrder,
} from '@loomtiq/contracts';
import { OrderScreen, productionOrderSampleIds, type ProductionApi } from '@loomtiq/production/ui';
import {
  expectNoViolations,
  productionApiWith,
  productionGrants,
  renderInKit,
} from './production-fixtures';

const FINISH = 'Finish line';
const viewOnly = productionGrants('order', 'view');
const operatorGrants = [...viewOnly, ...productionGrants('dispensing', 'save')];

interface ShownLines {
  /** What the server would give another way for the sample order in progress. */
  change?: Partial<ProductionOrder>;
  grants?: Readonly<typeof viewOnly>;
  finishLine?: ProductionApi['finishLine'];
}

async function sampleOrder(): Promise<ProductionOrder> {
  const order = await productionApiWith().order(productionOrderSampleIds.inProgress);
  if (order === null) {
    throw new Error('The sample has no order in progress.');
  }
  return order;
}

/** Shows the sample order, whose line 1 is finished and whose line 4 is used by packing. */
async function showLines({ change = {}, grants = operatorGrants, finishLine }: ShownLines = {}) {
  const order = { ...(await sampleOrder()), ...change };
  const readOrder = vi.fn(() => Promise.resolve(order));
  const { container } = renderInKit(
    <OrderScreen
      api={productionApiWith({
        order: readOrder,
        ...(finishLine === undefined ? {} : { finishLine }),
      })}
      grants={grants}
      orderId={order.orderId}
      listHref="/production/orders"
      onCrumb={vi.fn()}
    />,
  );
  await screen.findByRole('table', { name: 'Materials' });
  return { order, readOrder, container };
}

const materialRows = () =>
  within(screen.getByRole('table', { name: 'Materials' }))
    .getAllByRole('row')
    .slice(1);

/** For each line, whether it offers to be finished. */
const linesOffered = () =>
  materialRows().map((row) => within(row).queryByRole('button', { name: FINISH }) !== null);

async function openDialog(lineNo: number) {
  const row = materialRows()[lineNo - 1];
  if (row === undefined) {
    throw new Error(`The order shows no line ${lineNo}.`);
  }
  fireEvent.click(within(row).getByRole('button', { name: FINISH }));
  return screen.findByRole('dialog', { name: `Finish line ${lineNo}` });
}

const confirm = (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: /Finish line$/ }));
};

describe('finishing a line of an order', () => {
  it.each(['released', 'in_progress'] as const)(
    '#2274 TC1 is offered on every open line of an order that is %s',
    async (status) => {
      await showLines({ change: { status } });
      expect(linesOffered()).toEqual([false, true, true, true]);
    },
  );

  it('#2274 TC1 is offered on a line without limits', async () => {
    const { lines } = await sampleOrder();
    const unlimited = lines.map((line) => ({ ...line, lowerLimit: null, upperLimit: null }));
    await showLines({ change: { lines: unlimited } });
    expect(linesOffered()).toEqual([false, true, true, true]);
    expect(await openDialog(2)).toHaveTextContent(
      '84.5 kg was dispensed. This line has no limits. Nothing more can be dispensed against it afterwards.',
    );
  });

  it('#2274 TC2 is not offered on a line that is finished', async () => {
    const { lines } = await sampleOrder();
    const finished = lines[0]?.finished ?? null;
    expect(finished).not.toBeNull();
    await showLines({ change: { lines: lines.map((line) => ({ ...line, finished })) } });
    expect(linesOffered()).toEqual([false, false, false, false]);
  });

  it.each([
    ['an order that is a draft', { change: { status: 'draft', number: null } }],
    ['an order that is completed', { change: { status: 'completed' } }],
    ['an order that is closed', { change: { status: 'closed' } }],
    ['an order that is cancelled', { change: { status: 'cancelled' } }],
    ['a person who may only look', { grants: viewOnly }],
    [
      'a person who may only accept deviations',
      { grants: [...viewOnly, ...productionGrants('dispensing', 'approve')] },
    ],
  ] as const)('#2274 TC2 is not offered on or to %s', async (_case, shown) => {
    await showLines(shown);
    expect(linesOffered()).toEqual([false, false, false, false]);
  });

  it('#2274 TC3 sends the line once it is confirmed, and reads the order again', async () => {
    const finishLine = vi.fn(productionApiWith().finishLine);
    const { order, readOrder } = await showLines({ finishLine });
    const dialog = await openDialog(2);
    expect(finishLine).not.toHaveBeenCalled();
    confirm(dialog);
    await waitFor(() => {
      expect(readOrder).toHaveBeenCalledTimes(2);
    });
    expect(finishLine).toHaveBeenCalledExactlyOnceWith({
      commandId: expect.any(String),
      orderLineId: order.lines[1]?.lineId,
    });
  });

  it('#2274 TC4 says in words that the line is below its lower limit, and stays open', async () => {
    const { code, message } = productionFloorErrors.belowLowerLimit;
    const { readOrder } = await showLines({
      finishLine: () => Promise.resolve({ ok: false, failure: { code, message } }),
    });
    const dialog = await openDialog(2);
    confirm(dialog);
    expect(await within(dialog).findByText(message)).toBeInTheDocument();
    expect(readOrder).toHaveBeenCalledOnce();
  });

  it('#2274 TC5 sends the same command again after an answer that was lost', async () => {
    const sent: FinishLineCommand[] = [];
    await showLines({
      finishLine: (command) => {
        sent.push(command);
        return Promise.reject(new Error('offline'));
      },
    });
    const dialog = await openDialog(2);
    confirm(dialog);
    await within(dialog).findByRole('alert');
    confirm(dialog);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]).toEqual(sent[0]);
  });

  it('#2274 TC6 shows what was dispensed and the limits, without an accessibility fault', async () => {
    const { order, container } = await showLines();
    const dialog = await openDialog(2);
    const { lowerLimit, upperLimit } = order.lines[1] ?? {};
    expect(dialog).toHaveTextContent(
      `84.5 kg was dispensed. The limits are ${lowerLimit?.value} kg and ${upperLimit?.value} kg. Nothing more can be dispensed against this line afterwards`,
    );
    await expectNoViolations(container);
    await expectNoViolations(dialog);
  });

  it('#2274 TC6 says that packing uses the material of the line', async () => {
    await showLines();
    expect(await openDialog(4)).toHaveTextContent(
      /Packing uses this material.*This cannot be undone\./,
    );
  });
});
