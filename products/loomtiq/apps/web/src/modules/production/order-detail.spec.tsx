import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProductionOrder } from '@loomtiq/contracts';
import { OrderScreen, productionOrderSampleIds } from '@loomtiq/production/ui';
import {
  expectNoViolations,
  productionApiWith,
  productionGrants,
  renderInKit,
  rowsOf,
} from './production-fixtures';

async function sampleOrder(orderId: string): Promise<ProductionOrder> {
  const order = await productionApiWith().order(orderId);
  if (order === null) {
    throw new Error(`There is no sample order ${orderId}.`);
  }
  return order;
}

async function showOrder(orderId: string, change: Partial<ProductionOrder> = {}) {
  const order = { ...(await sampleOrder(orderId)), ...change };
  return renderInKit(
    <OrderScreen
      api={productionApiWith({ order: () => Promise.resolve(order) })}
      grants={productionGrants('order', 'view')}
      orderId={orderId}
      listHref="/production/orders"
      onCrumb={vi.fn()}
    />,
  );
}

const { draft, released, inProgress } = productionOrderSampleIds;
const table = (name: string) => screen.findByRole('table', { name });

describe('the detail of a production order', () => {
  it('#1522 TC1 shows what was dispensed against both limits, and says what is beyond them', async () => {
    await showOrder(inProgress);

    const [powder, liquid, extra, bulk] = rowsOf(await table('Materials'));
    expect(powder).toContain('166.667 kg | 160 kg | 170.833 kg | 161.2 kg | Within the limits');
    expect(liquid).toContain('83.333 kg | 84.166 kg | 84.5 kg | Above the upper limit');
    expect(extra).toContain('2 kg | 0 kg | 2 kg | 1 kg | Within the limits');
    expect(bulk).toContain('170 kg | 170 kg | 170 kg | — | Used by packing, see below');
  });

  it('#1522 TC1 says that a line is below its lower limit once the order takes no more', async () => {
    await showOrder(released, { status: 'completed' });
    expect(rowsOf(await table('Materials'))[0]).toContain('0 kg | Below the lower limit');
  });

  it('#1522 TC1 marks a line beyond the recipe', async () => {
    await showOrder(inProgress);
    expect(rowsOf(await table('Materials'))[2]).toContain('POW-01 Fine powder Extra');
  });

  it('#1522 TC1 says when a line has no limits to compare with', async () => {
    const { lines } = await sampleOrder(inProgress);
    await showOrder(inProgress, {
      lines: lines.map((line) => ({ ...line, rounded: null, lowerLimit: null, upperLimit: null })),
    });
    expect(rowsOf(await table('Materials'))[0]).toContain('Cannot be compared');
  });

  it('#1522 TC1 says that nothing was dispensed', async () => {
    await showOrder(released);
    expect(rowsOf(await table('Materials'))[0]).toContain('Nothing dispensed');
  });

  it('#1522 TC2 shows expected, reported and yield of each output', async () => {
    await showOrder(inProgress);
    expect(rowsOf(await table('Outputs'))).toEqual([
      'Main output | MIX-10 Base mix | 242.5 kg | 240 kg | 98.969072 %',
      'Packed | KIT-01 Starter kit | 40 pcs | 38 pcs | 95 %',
    ]);
  });

  it('#1522 TC2 shows the loss of each lot that was packed, or why there is none', async () => {
    await showOrder(inProgress);
    expect(rowsOf(await table('Packing from the main output'))).toEqual([
      'MIX-L-0007 | 161.5 kg | 1.5 kg | 163 kg',
      'MIX-L-0008 | Cannot be compared: the lot has no value for solid_share | 12 kg',
    ]);
  });

  it('#1522 TC3 lists who changed the status, when and why', async () => {
    await showOrder(inProgress);
    expect(rowsOf(await table('Status history'))).toEqual([
      'Draft | Planner One | 20 Dec 2026, 05:10 | The order was drafted',
      'Released | Supervisor One | 21 Dec 2026, 04:00 | The order was released',
      'In progress | Operator One | 22 Dec 2026, 06:00 | The first material was dispensed',
      'In progress | Supervisor One | 22 Dec 2026, 08:00 | A stock movement was reversed: Wrong quantity',
    ]);
  });

  it('#1522 TC3 says why an order was cancelled', async () => {
    const { history } = await sampleOrder(released);
    await showOrder(released, {
      status: 'cancelled',
      history: [
        ...history,
        {
          by: { id: '0199c1a0-6c30-7abc-8def-0000000000c9', name: 'Planner One' },
          at: '2026-12-22T05:00:00.000Z',
          from: 'released',
          to: 'cancelled',
          reason: 'cancelled',
          reasonCode: 'no_longer_needed',
          movementId: null,
        },
      ],
    });
    expect(rowsOf(await table('Status history')).at(-1)).toContain('No longer needed');
  });

  it('#1522 TC4 shows the preview of a draft and no figures that only a released order has', async () => {
    await showOrder(draft);
    expect(await screen.findByText(/^Preview\./)).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Dispensed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Outputs' })).not.toBeInTheDocument();
  });

  it('#1522 TC5 shows on its line which limit was accepted, by whom, when and why', async () => {
    await showOrder(inProgress);
    const [, powder, liquid] = within(await table('Materials')).getAllByRole('row');
    expect(powder).toHaveTextContent(
      'New lower limit accepted by Supervisor One, 22 Dec 2026, 06:30: The bag held less than its label says.',
    );
    expect(liquid).toHaveTextContent('New upper limit accepted by Supervisor One');
  });

  it.each([draft, inProgress])('has no accessibility fault on order %s', async (orderId) => {
    const { container } = await showOrder(orderId);
    await table('Status history');
    await expectNoViolations(container);
  });
});
