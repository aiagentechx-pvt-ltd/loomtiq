import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GatePassSheet as GatePassSheetData } from '@loomtiq/contracts';
import {
  GatePassSheet,
  InboundBoard,
  MemoryPurchasingReadApi,
  sampleGatePassSheet,
  type GatePassApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const receiptId = '0199b2a0-7c31-7abc-8def-010000000001';

function apiOf(result: GatePassSheetData | null | 'fail'): GatePassApi {
  return {
    gatePassSheet: () =>
      result === 'fail'
        ? Promise.reject(new Error('gate pass failed'))
        : Promise.resolve(result === null ? null : structuredClone(result)),
    gatePassByCode: () => Promise.resolve(null),
    issueGatePass: () => Promise.reject(new Error('not used')),
  };
}

function renderSheet(api: GatePassApi) {
  return render(
    <UiKitProvider timeZone="UTC">
      <GatePassSheet api={api} expectedReceiptId={receiptId} />
    </UiKitProvider>,
  );
}

describe('gate pass sheet', () => {
  it('RCV-T13 TC1 shows the number, vehicle, driver, seal, issuer, lines and the QR', async () => {
    const sheet = sampleGatePassSheet(receiptId);
    renderSheet(apiOf(sheet));

    const document = await screen.findByRole('article', { name: 'Gate pass GP-00001' });
    expect(within(document).getByText('Gate pass GP-00001')).toBeInTheDocument();
    expect(within(document).getByText('First Supplier', { exact: false })).toBeInTheDocument();
    expect(within(document).getByText('VEH-0001')).toBeInTheDocument();
    expect(within(document).getByText('Driver One')).toBeInTheDocument();
    expect(within(document).getByText('SEAL-001')).toBeInTheDocument();
    expect(within(document).getByText('Counter One')).toBeInTheDocument();
    expect(within(document).getByText('Received at gate: ____')).toBeInTheDocument();

    const rows = within(within(document).getByRole('table')).getAllByRole('row');
    expect(within(rows[1] ?? document).getByText('PO-00001 · 1')).toBeInTheDocument();
    expect(within(rows[1] ?? document).getByText('3')).toBeInTheDocument();
    expect(within(rows[1] ?? document).getByText('300.000 kg')).toBeInTheDocument();
    expect(within(rows[2] ?? document).getByText('2')).toBeInTheDocument();

    const passCode = sheet.gatePass?.passCode ?? '';
    expect(within(document).getByRole('img', { name: passCode })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
  });

  it('RCV-T13 TC1 Print calls window.print', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderSheet(apiOf(sampleGatePassSheet(receiptId)));

    await userEvent.click(await screen.findByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('RCV-T13 TC2 shows the lines and "No gate pass yet" with no QR and no Print button', async () => {
    renderSheet(apiOf(sampleGatePassSheet(receiptId, { issued: false })));

    expect(await screen.findByText('No gate pass yet')).toBeInTheDocument();
    expect(screen.getByText('PO-00001 · 2')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
  });

  it('RCV-T13 TC3 says so when the expected receipt is missing', async () => {
    renderSheet(apiOf(null));
    expect(await screen.findByText('That expected receipt was not found.')).toBeInTheDocument();
  });

  it('RCV-T13 TC3 offers Retry when the load fails', async () => {
    renderSheet(apiOf('fail'));
    expect(await screen.findByText('The gate pass could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('inbound board gate pass action', () => {
  it('RCV-T13 TC4 a row with an expected receipt opens its gate pass; a goods-receipt-only row has no item', async () => {
    const page = await new MemoryPurchasingReadApi().inboundBoard({
      pageSize: 5,
      stages: ['expected', 'unloading', 'in_review'],
    });
    const [expectedRow] = page.rows;
    if (expectedRow === undefined || expectedRow.expectedReceiptId === null) {
      throw new Error('The sample has no expected receipt row.');
    }
    const receiptOnlyRow = {
      ...expectedRow,
      expectedReceiptId: null,
      expectedReceiptNumber: null,
      goodsReceiptId: '0199b2a0-7c31-7abc-8def-130000000001',
      goodsReceiptNumber: 'GR-00001',
    };
    const onOpenGatePass = vi.fn();
    render(
      <UiKitProvider timeZone="UTC">
        <InboundBoard
          api={new MemoryPurchasingReadApi([expectedRow, receiptOnlyRow])}
          onOpenRow={vi.fn()}
          onOpenGatePass={onOpenGatePass}
        />
      </UiKitProvider>,
    );

    const table = await screen.findByRole('table', { name: 'Inbound' });
    fireEvent.click(
      within(table).getByRole('button', {
        name: `Row actions ${expectedRow.expectedReceiptNumber ?? ''}`,
      }),
    );
    fireEvent.click(await screen.findByText('Gate pass'));
    expect(onOpenGatePass).toHaveBeenCalledWith(expectedRow.expectedReceiptId);

    expect(within(table).queryByRole('button', { name: 'Row actions GR-00001' })).toBeNull();
  });
});
