import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gatePassErrors, supplierPortalErrors, type GatePassSheet } from '@loomtiq/contracts';
import {
  MemorySupplierPortalApi,
  sampleGatePassSheet,
  SupplierGatePassScreen,
  supplierPortalSampleIds,
  type SupplierPortalApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const shipmentId = supplierPortalSampleIds.shipmentWithoutPass;
const issued: GatePassSheet = sampleGatePassSheet(shipmentId);
const unissued: GatePassSheet = sampleGatePassSheet(shipmentId, { issued: false });

/** A portal whose sheet is the one the spec holds, switching to the issued sheet after an issue. */
function portalWith(sheet: GatePassSheet, issue?: SupplierPortalApi['issueGatePass']) {
  let current = sheet;
  const base = new MemorySupplierPortalApi();
  const issueGatePass = vi.fn<SupplierPortalApi['issueGatePass']>(
    issue ??
      (({ commandId }) => {
        current = issued;
        const { gatePass } = issued;
        return Promise.resolve({
          ok: true,
          result: {
            commandId,
            gatePassId: gatePass?.gatePassId ?? '',
            number: gatePass?.number ?? '',
            passCode: gatePass?.passCode ?? '',
          },
        });
      }),
  );
  const api: SupplierPortalApi = {
    ...base,
    gatePassSheet: () => Promise.resolve(structuredClone(current)),
    issueGatePass,
  };
  return { api, issueGatePass };
}

function renderScreen(api: SupplierPortalApi) {
  render(
    <UiKitProvider timeZone="UTC">
      <SupplierGatePassScreen api={api} expectedReceiptId={shipmentId} />
    </UiKitProvider>,
  );
}

function type(name: RegExp, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}

async function fillAndIssue() {
  await screen.findByRole('button', { name: 'Issue gate pass' });
  type(/^Vehicle/, 'VEH-0001');
  type(/^Driver/, 'Driver One');
  fireEvent.click(screen.getByRole('button', { name: 'Issue gate pass' }));
}

describe('supplier gate pass screen', () => {
  it('SUP-W02 TC3 shows the portal crumb and no Inbound crumb', async () => {
    renderScreen(portalWith(issued).api);

    await screen.findByRole('article', { name: 'Gate pass GP-00001' });

    expect(screen.getByText('Supplier portal')).toBeInTheDocument();
    expect(screen.queryByText('Inbound')).not.toBeInTheDocument();
  });

  it('SUP-W02 TC3 keeps the typed fields when the host re-renders', async () => {
    const { api } = portalWith(unissued);
    const ui = () => (
      <UiKitProvider timeZone="UTC">
        <SupplierGatePassScreen api={api} expectedReceiptId={shipmentId} />
      </UiKitProvider>
    );
    const view = render(ui());
    await screen.findByRole('button', { name: 'Issue gate pass' });
    type(/^Vehicle/, 'VEH-0001');

    view.rerender(ui());

    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('VEH-0001');
  });

  it('SUP-W02 TC3 shows the issue form for a shipment without a pass, then the sheet with Print', async () => {
    const { api, issueGatePass } = portalWith(unissued);
    renderScreen(api);

    await fillAndIssue();

    expect(await screen.findByRole('article', { name: 'Gate pass GP-00001' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue gate pass' })).not.toBeInTheDocument();
    expect(issueGatePass.mock.calls[0]?.[0]).toMatchObject({
      expectedReceiptId: shipmentId,
      vehicleRef: 'VEH-0001',
      driverName: 'Driver One',
      sealRef: null,
    });
  });

  it('SUP-W02 TC3 shows the sheet and no issue form for a shipment with a pass', async () => {
    renderScreen(portalWith(issued).api);

    expect(await screen.findByRole('article', { name: 'Gate pass GP-00001' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue gate pass' })).not.toBeInTheDocument();
  });

  it.each([
    ['supplier_not_yours', supplierPortalErrors.supplierNotYours],
    ['rate_limited', supplierPortalErrors.rateLimited],
    ['a receipt that is not submitted', gatePassErrors.expectedReceiptNotSubmitted],
  ])('SUP-W02 TC4 shows %s inline with its message', async (_name, error) => {
    const { api } = portalWith(unissued, () =>
      Promise.resolve({ ok: false, failure: { code: error.code, message: error.message } }),
    );
    renderScreen(api);

    await fillAndIssue();

    expect(await screen.findByText(error.message)).toBeInTheDocument();
  });
});
