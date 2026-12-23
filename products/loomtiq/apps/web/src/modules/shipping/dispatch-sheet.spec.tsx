import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { DispatchSheet } from '@loomtiq/contracts';
import {
  createShippingSample,
  DispatchSheetView,
  MemoryShippingApi,
  shippingSampleIds,
  shippingSamplePassCode,
} from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderSheet(dispatchId: string) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispatchSheetView
        api={new MemoryShippingApi({ withSampleDispatches: true })}
        dispatchId={dispatchId}
      />
    </UiKitProvider>,
  );
}

async function choose(name: string) {
  await userEvent.click(await screen.findByRole('tab', { name }));
}

function extraLine(over: Partial<DispatchSheet['lines'][number]>): DispatchSheet['lines'][number] {
  const [first] = createShippingSample().ready.lines;
  if (!first) {
    throw new Error('The sample dispatch has no line.');
  }
  return { ...first, ...over };
}

describe('dispatch documents', () => {
  it('FGD-T12 TC1 the gate pass holds the pass code in its QR, not the number, on one article', async () => {
    renderSheet(shippingSampleIds.readyDispatch);
    await choose('Gate pass');

    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('img', { name: shippingSamplePassCode })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'GP-00001' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Gate pass GP-00001' })).toBeTruthy();
  });

  it('FGD-T12 TC2 the dispatch note shows every line under its named unit with the unit total', async () => {
    renderSheet(shippingSampleIds.readyDispatch);

    const unit = await screen.findByRole('region', { name: 'Unit C1' });
    const cells = within(unit)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual(['item_a Item A', '—', 'DOCK-1', '12 pcs', '12 pcs']);
    expect(within(unit).getByText('Unit total')).toBeTruthy();
    expect(screen.getByText('First Customer')).toBeTruthy();
    expect(screen.getByText('TRK-7781')).toBeTruthy();
  });

  it('#462 TC5 the dispatch note and the gate pass show the delivery note', async () => {
    renderSheet(shippingSampleIds.readyDispatch);

    for (const name of ['Dispatch note', 'Gate pass']) {
      await choose(name);
      expect(screen.getByText('Delivery note').nextElementSibling?.textContent).toBe('DN-1140');
    }
  });

  it('FGD-T12 TC3 the picking list orders rows by place then unit and gives each an empty box', async () => {
    const { ready } = createShippingSample();
    const sheet: DispatchSheet = {
      ...ready,
      lines: [
        extraLine({ lineNumber: 1, place: { id: ready.lines[0]?.place.id ?? '', code: 'B-2' } }),
        extraLine({ lineNumber: 2, namedUnit: { id: shippingSampleIds.handlingUnit, code: 'C9' } }),
        extraLine({ lineNumber: 3, namedUnit: { id: shippingSampleIds.handlingUnit, code: 'C1' } }),
      ],
    };
    const api = { dispatch: () => Promise.resolve(sheet) };
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <DispatchSheetView api={api} dispatchId={sheet.dispatchId} />
      </UiKitProvider>,
    );
    await choose('Picking list');

    const table = await screen.findByRole('table', { name: 'Lines to pick' });
    const rows = within(table).getAllByRole('row').slice(1);
    const placeAndUnit = rows.map((row) =>
      within(row)
        .getAllByRole('cell')
        .slice(0, 2)
        .map((cell) => cell.textContent),
    );
    expect(placeAndUnit).toEqual([
      ['B-2', 'C1'],
      ['DOCK-1', 'C1'],
      ['DOCK-1', 'C9'],
    ]);
    expect(within(table).getAllByLabelText('Picked: item_a')).toHaveLength(3);
    expect(within(rows[0] as HTMLElement).getAllByRole('cell')).toHaveLength(6);
  });

  it('FGD-T12 TC5 a shipped dispatch shows when it shipped on all three documents', async () => {
    renderSheet(shippingSampleIds.shippedDispatch);

    for (const name of ['Dispatch note', 'Gate pass', 'Picking list']) {
      await choose(name);
      expect(screen.getByText('Shipped at 1 Dec 2026, 09:00')).toBeTruthy();
    }
  });

  it('FGD-T12 TC5 a ready dispatch does not say it shipped', async () => {
    renderSheet(shippingSampleIds.readyDispatch);
    await screen.findByRole('article');

    expect(screen.queryByText(/Shipped at/)).toBeNull();
  });
});

describe('gate pass parity', () => {
  it('FGD-PARITY TC4 the gate pass has the dispatch band, who it goes to, an items table of its lines and the signature footer', async () => {
    renderSheet(shippingSampleIds.readyDispatch);
    await choose('Gate pass');

    expect(screen.getByText('GATE PASS — MATERIAL DISPATCH')).toBeTruthy();
    expect(screen.getByText('Riverside plant → First Customer · Port')).toBeTruthy();
    const items = screen.getByRole('table', { name: 'Items on this pass' });
    const cells = within(within(items).getAllByRole('row')[1] as HTMLElement)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual(['1', 'item_a Item A', 'L-2190', 'C1', '12 pcs']);
    expect(screen.getByText('Prepared by: Clerk One')).toBeTruthy();
    expect(screen.getByText('Approved by: ________')).toBeTruthy();
  });

  it('#463 TC1 a line whose stock has no lot shows a dash in the Lot column', async () => {
    const { ready } = createShippingSample();
    const sheet: DispatchSheet = { ...ready, lines: [extraLine({ lotCode: null })] };
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <DispatchSheetView
          api={{ dispatch: () => Promise.resolve(sheet) }}
          dispatchId={sheet.dispatchId}
        />
      </UiKitProvider>,
    );
    await choose('Gate pass');

    const items = screen.getByRole('table', { name: 'Items on this pass' });
    expect(within(items).getByRole('columnheader', { name: 'Lot' })).toBeTruthy();
    expect(within(items).getAllByRole('cell')[2]?.textContent).toBe('—');
  });

  it('#463 TC2 a dispatch without a destination names the branch and the customer only', async () => {
    const { ready } = createShippingSample();
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <DispatchSheetView
          api={{ dispatch: () => Promise.resolve({ ...ready, destination: null }) }}
          dispatchId={ready.dispatchId}
        />
      </UiKitProvider>,
    );
    await choose('Gate pass');

    expect(screen.getByText('Riverside plant → First Customer')).toBeTruthy();
  });

  it('#1043 TC1 two lines of one item with different variants each show their variant', async () => {
    const { ready } = createShippingSample();
    const sheet: DispatchSheet = {
      ...ready,
      lines: [
        extraLine({
          lineNumber: 1,
          variant: { id: '0199b2a0-7c31-7abc-8def-470000000001', code: 'M', label: 'Medium' },
        }),
        extraLine({
          lineNumber: 2,
          variant: { id: '0199b2a0-7c31-7abc-8def-470000000002', code: 'L', label: 'Large' },
        }),
      ],
    };
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <DispatchSheetView
          api={{ dispatch: () => Promise.resolve(sheet) }}
          dispatchId={sheet.dispatchId}
        />
      </UiKitProvider>,
    );
    await choose('Gate pass');

    const items = screen.getByRole('table', { name: 'Items on this pass' });
    expect(within(items).getByRole('cell', { name: 'item_a Item A Medium' })).toBeTruthy();
    expect(within(items).getByRole('cell', { name: 'item_a Item A Large' })).toBeTruthy();
  });

  it('#1043 TC2 a line without a variant shows only its item', async () => {
    renderSheet(shippingSampleIds.readyDispatch);
    await choose('Gate pass');

    const items = screen.getByRole('table', { name: 'Items on this pass' });
    expect(within(items).getAllByRole('cell')[1]?.textContent).toBe('item_a Item A');
  });

  it('#980 TC4 every document of a cancelled dispatch carries the Cancelled band, and the gate pass has no QR', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    await memory.cancelDispatch({
      commandId: '0199b2a0-7c31-7abc-8def-000000000097',
      businessDate: '2026-12-01',
      dispatchId: shippingSampleIds.readyDispatch,
      expectedVersion: 1,
      reason: 'Wrong customer',
    });
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <DispatchSheetView api={memory} dispatchId={shippingSampleIds.readyDispatch} />
      </UiKitProvider>,
    );

    for (const name of ['Dispatch note', 'Gate pass', 'Picking list']) {
      await choose(name);
      expect(screen.getByText('CANCELLED — NOT VALID')).toBeTruthy();
    }
    await choose('Gate pass');
    expect(screen.queryByRole('img', { name: shippingSamplePassCode })).toBeNull();
    expect(screen.getByText('Cancelled', { selector: 'strong' })).toBeTruthy();
  });

  it('#980 TC4 a ready dispatch shows no Cancelled band', async () => {
    renderSheet(shippingSampleIds.readyDispatch);
    await screen.findByRole('region', { name: 'Unit C1' });

    expect(screen.queryByText('CANCELLED — NOT VALID')).toBeNull();
  });
});
