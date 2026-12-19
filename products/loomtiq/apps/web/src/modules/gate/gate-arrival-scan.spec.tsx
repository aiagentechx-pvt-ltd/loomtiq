import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GatePassSheet } from '@loomtiq/contracts';
import {
  createGatePassSheet,
  createGateSample,
  gateSamplePassCode,
  GateScreen,
  MemoryGateApi,
  type ExpectedReceiptChoice,
  type FindGatePass,
} from '@loomtiq/gate/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const PASS_CODE = 'gp-0199b2a0-7c31-4abc-8def-000000000001';
const OUTSIDE_RECEIPT_ID = '0199b2a0-7c31-7abc-8def-2100000000aa';

const outsideChoice: ExpectedReceiptChoice = {
  expectedReceiptId: OUTSIDE_RECEIPT_ID,
  expectedReceiptNumber: 'ER-00009',
  supplier: { code: 'SUP-002', name: 'Second Supplier' },
};

function sheetFor(
  choice: ExpectedReceiptChoice,
  status: GatePassSheet['expectedReceipt']['status'] = 'submitted',
): GatePassSheet {
  return {
    expectedReceipt: {
      id: choice.expectedReceiptId,
      number: choice.expectedReceiptNumber,
      status,
      supplier: { id: OUTSIDE_RECEIPT_ID, ...choice.supplier },
      supplierDocumentRef: null,
      expectedArrivalDate: '2026-12-14',
      vehicleRef: null,
    },
    lines: [],
    packageCount: 4,
    gatePass: {
      gatePassId: OUTSIDE_RECEIPT_ID,
      number: 'GP-00001',
      passCode: PASS_CODE,
      vehicleRef: 'TRK-1001',
      driverName: 'Driver One',
      sealRef: null,
      issuedBy: { kind: 'buyer', id: OUTSIDE_RECEIPT_ID, name: 'Buyer One' },
      issuedAt: '2026-12-13T08:00:00.000Z',
    },
  };
}

function renderGate(findGatePass: FindGatePass | undefined, api?: MemoryGateApi) {
  const sample = createGateSample();
  const gateApi = api ?? new MemoryGateApi({ choices: [sample.choice] });
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <GateScreen
        api={gateApi}
        expectedReceiptChoices={[sample.choice]}
        loadWaiting={async () => []}
        findGatePass={findGatePass}
        canRecordGateIn
        canRecordGateOut
      />
    </UiKitProvider>,
  );
  return { sample, gateApi };
}

async function scan(text: string) {
  await screen.findByRole('heading', { name: 'Vehicles on site' });
  const field = screen.getByRole('textbox', { name: 'Gate pass or expected receipt' });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: 'Enter' });
}

describe('gate arrival scan', () => {
  it('#726 TC1 the verified card names the receipt and supplier, and vehicle and driver hold the pass values', async () => {
    renderGate(async () => sheetFor(createGateSample().choice));
    await scan(PASS_CODE);

    const card = await screen.findByText(/^Gate pass GP-00001 verified/);
    expect(card.textContent).toContain('ER-7701 · First Supplier · 4 packages · TRK-1001');
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('TRK-1001');
    expect(screen.getByRole('textbox', { name: /^Driver name/ })).toHaveValue('Driver One');
  });

  it('#726 TC2 a pass for a receipt outside the loaded choices shows the card and the command carries its id', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ choices: [sample.choice, outsideChoice] });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    renderGate(async () => sheetFor(outsideChoice), api);
    await screen.findByRole('heading', { name: 'Vehicles on site' });
    fireEvent.click(screen.getByRole('checkbox', { name: /^ER-7701/ }));
    await scan(PASS_CODE);

    const card = await screen.findByText(/^Gate pass GP-00001 verified/);
    expect(card.textContent).toContain('ER-00009 · Second Supplier');
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

    await waitFor(() => {
      expect(recordGateIn).toHaveBeenCalledTimes(1);
    });
    expect(recordGateIn.mock.calls[0]?.[0]).toMatchObject({
      expectedReceiptIds: [OUTSIDE_RECEIPT_ID],
    });
  });

  it('#726 TC6 after a scan no checkbox named after the receipts is on screen', async () => {
    renderGate(async () => sheetFor(createGateSample().choice));
    expect(await screen.findByRole('heading', { name: 'Vehicles on site' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^ER-7701/ })).toBeInTheDocument();
    await scan(PASS_CODE);

    await screen.findByText(/^Gate pass GP-00001 verified/);
    expect(screen.queryByRole('group', { name: 'Expected receipts' })).not.toBeInTheDocument();
  });

  const unknownCode = 'gp-0199b2a0-7c31-4abc-8def-0000000000ff';
  it.each([
    {
      name: 'an unknown code',
      lookup: async () => null,
      text: unknownCode,
      message: `No gate pass ${unknownCode} in this branch`,
      ticked: false,
    },
    {
      name: 'a voided expected receipt',
      lookup: async () => sheetFor(outsideChoice, 'voided'),
      text: PASS_CODE,
      message: 'Expected receipt ER-00009 is voided; it cannot come in',
      ticked: false,
    },
    {
      name: 'a typed receipt number in lower case',
      lookup: async () => null,
      text: 'er-7701',
      message: null,
      ticked: true,
    },
    {
      name: 'text that matches nothing',
      lookup: async () => null,
      text: 'ER-12345',
      message: 'Nothing matches ER-12345',
      ticked: false,
    },
  ])('RCV-T17 TC3 $name', async ({ lookup, text, message, ticked }) => {
    renderGate(lookup);
    await scan(text);

    if (message) expect(await screen.findByText(message)).toBeInTheDocument();
    if (ticked) expect(screen.getByRole('checkbox', { name: /^ER-7701/ })).toBeChecked();
    else expect(screen.getByRole('checkbox', { name: /^ER-7701/ })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /^ER-00009/ })).not.toBeInTheDocument();
  });

  it('RCV-T17 TC3 a failed lookup shows an inline error and leaves the form unchanged', async () => {
    renderGate(async () => {
      throw new Error('network down');
    });
    await scan(PASS_CODE);

    expect(
      await screen.findByText('The gate pass could not be looked up. Try again.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: /^ER-7701/ })).not.toBeChecked();
  });

  it('RCV-T17 TC4 the command carries the vehicle the guard edited after the scan', async () => {
    const sample = createGateSample();
    const api = new MemoryGateApi({ choices: [sample.choice] });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    renderGate(async () => sheetFor(sample.choice), api);
    await scan(PASS_CODE);
    await screen.findByText(/^Gate pass GP-00001/);

    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-2002' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

    await waitFor(() => {
      expect(recordGateIn).toHaveBeenCalledTimes(1);
    });
    expect(recordGateIn.mock.calls[0]?.[0]).toMatchObject({
      vehicleRef: 'TRK-2002',
      driverName: 'Driver One',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
    });
  });

  it('RCV-T17 TC5 without a lookup the form has no scan field', async () => {
    renderGate(undefined);

    await screen.findByRole('heading', { name: 'Vehicles on site' });
    expect(
      screen.queryByRole('textbox', { name: 'Gate pass or expected receipt' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toBeInTheDocument();
  });

  describe('#727 seal check', () => {
    const passSeal = 'SL-220931';

    async function scanSealedPass() {
      renderGate(async () => createGatePassSheet('2026-12-14', passSeal));
      await scan(gateSamplePassCode);
      await screen.findByText(/^Gate pass GP-00001 verified/);
    }

    function typeSeal(value: string) {
      fireEvent.change(screen.getByRole('textbox', { name: /^Seal no\./ }), { target: { value } });
    }

    it('#727 TC8 leaves the seal field empty after a scan and compares what the guard types', async () => {
      await scanSealedPass();
      expect(screen.getByRole('textbox', { name: /^Seal no\./ })).toHaveValue('');
      expect(screen.getByText('Seal not entered')).toBeInTheDocument();

      typeSeal('SL-1');
      expect(screen.getByText(`Seal differs from the gate pass (${passSeal})`)).toBeInTheDocument();

      typeSeal(passSeal);
      expect(screen.getByText(`Seal ${passSeal} matches`)).toBeInTheDocument();
    });

    it('#727 TC8 clears a typed seal when a pass is scanned again', async () => {
      await scanSealedPass();
      typeSeal('SL-1');
      await scan(gateSamplePassCode);

      await waitFor(() => {
        expect(screen.getByRole('textbox', { name: /^Seal no\./ })).toHaveValue('');
      });
    });

    it('#727 TC8 shows no seal chip before a pass is verified', async () => {
      renderGate(async () => null);
      await screen.findByRole('heading', { name: 'Vehicles on site' });
      typeSeal('SL-1');

      expect(screen.queryByText(/^Seal (not entered|differs|\S+ matches)/)).not.toBeInTheDocument();
    });
  });
});
