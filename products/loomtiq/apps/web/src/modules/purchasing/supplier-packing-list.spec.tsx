import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { packingListErrors, supplierPortalErrors } from '@loomtiq/contracts';
import {
  MemorySupplierPortalApi,
  packingListSampleCommandId,
  packingListSampleFiles,
  sampleSupplierPortalHome,
  SupplierPackingListScreen,
  type SupplierPortalApi,
} from '@loomtiq/purchasing/ui';
import { writeRefusal } from '@loomtiq/write/envelope';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const { supplier } = sampleSupplierPortalHome();

function renderScreen(api: SupplierPortalApi) {
  const onOpenGatePass = vi.fn();
  const onCancel = vi.fn();
  render(
    <UiKitProvider timeZone="UTC">
      <SupplierPackingListScreen
        api={api}
        supplier={supplier}
        onOpenGatePass={onOpenGatePass}
        onCancel={onCancel}
      />
    </UiKitProvider>,
  );
  return { onOpenGatePass, onCancel };
}

function stepStates() {
  const steps = within(screen.getByRole('navigation', { name: 'Packing list steps' }));
  return steps
    .getAllByRole('listitem')
    .map((item) => /(Done|Current|Waiting)$/.exec(item.textContent)?.[1]);
}

async function uploadNamed(fileName: string) {
  await userEvent.click(screen.getByLabelText(/Expected arrival/));
  fireEvent.click(await screen.findByTitle('2026-12-10'));
  await userEvent.upload(
    screen.getByLabelText('Packing list file'),
    new File(['sample'], fileName, { type: 'text/csv' }),
  );
}

describe('supplier packing list screen', () => {
  it('SUP-W02 TC1 shows five steps and no supplier picker, and downloads the template from the portal', async () => {
    const api = new MemorySupplierPortalApi();
    const template = vi.spyOn(api, 'packingListTemplate');
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:template'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    renderScreen(api);

    const steps = within(await screen.findByRole('navigation', { name: 'Packing list steps' }));
    expect(steps.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '1Download templateWaiting',
      '2UploadCurrent',
      '3CheckWaiting',
      '4SubmitWaiting',
      '5Gate passWaiting',
    ]);
    expect(screen.queryByRole('combobox', { name: /Supplier/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Download template' }));

    expect(template).toHaveBeenCalledTimes(1);
  });

  it('#1816 TC2 does not ask a supplier for a supplier', async () => {
    renderScreen(new MemorySupplierPortalApi());

    expect(
      await screen.findByText('Choose the arrival date and file to preview.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Choose a supplier/)).not.toBeInTheDocument();
  });

  it('SUP-W02 TC1 previews the rows, submits the preview command id and offers the gate pass', async () => {
    const api = new MemorySupplierPortalApi();
    const commit = vi.spyOn(api, 'commitPackingList');
    const { onOpenGatePass, onCancel } = renderScreen(api);

    await uploadNamed(packingListSampleFiles.clean);
    const rows = await screen.findByRole('table', { name: 'Package rows' });
    expect(stepStates()).toEqual(['Done', 'Done', 'Current', 'Waiting', 'Waiting']);
    expect(within(rows).getByText('40 PCS')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText('Packing list ER-0002 submitted.')).toBeInTheDocument();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0]?.[0].request.commandId).toBe(packingListSampleCommandId);
    expect(commit.mock.calls[0]?.[0].request).not.toHaveProperty('supplierId');
    expect(stepStates()).toEqual(['Done', 'Done', 'Done', 'Done', 'Current']);
    expect(onCancel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Gate pass' }));
    expect(onOpenGatePass).toHaveBeenCalledTimes(1);
  });

  it('SUP-W02 TC1 shows a vehicle reference the server refuses inline instead of throwing', async () => {
    const api = new MemorySupplierPortalApi();
    const refusal = 'The vehicle reference is too long.';
    api.previewPackingList = () =>
      Promise.resolve({ ok: false, failure: { code: 'invalid', message: refusal } });
    const preview = vi.spyOn(api, 'previewPackingList');
    renderScreen(api);
    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'V'.repeat(101) },
    });

    await uploadNamed(packingListSampleFiles.clean);

    expect(await screen.findByText(refusal)).toBeInTheDocument();
    expect(preview.mock.calls[0]?.[0].request.vehicleRef).toHaveLength(101);
  });

  it('PUR-T10g TC1 says which receipt the document is on, and offers a supplier no replacement', async () => {
    renderScreen(new MemorySupplierPortalApi());

    await uploadNamed(packingListSampleFiles.liveReceipt);

    expect(await screen.findByText('This document is already on ER-0001.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replace it' })).not.toBeInTheDocument();
  });

  it('SUP-W02 TC4 shows a refused row with its reason and keeps Import disabled', async () => {
    renderScreen(new MemorySupplierPortalApi());

    await uploadNamed(packingListSampleFiles.bad);

    const rows = await screen.findByRole('table', { name: 'Package rows' });
    expect(
      within(rows).getByText('No open line of this supplier matches this purchase order and item.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it.each([
    ['supplier_not_yours', supplierPortalErrors.supplierNotYours],
    ['rate_limited', supplierPortalErrors.rateLimited],
    ['a refused file', packingListErrors.documentMissing],
  ])('SUP-W02 TC4 shows %s inline with its message', async (_name, error) => {
    const api = new MemorySupplierPortalApi();
    api.previewPackingList = () =>
      Promise.resolve({ ok: false, failure: { code: error.code, message: error.message } });
    renderScreen(api);

    await uploadNamed(packingListSampleFiles.clean);

    expect(await screen.findByText(error.message)).toBeInTheDocument();
  });

  it.each([
    supplierPortalErrors.rateLimited,
    { code: 'AUTH-005', message: 'You do not have access to this.' },
  ])(
    'SUP-W02 TC4 shows a submit refused with $code inline and keeps the preview',
    async (error) => {
      const api = new MemorySupplierPortalApi();
      api.commitPackingList = () => Promise.resolve(writeRefusal(error));
      renderScreen(api);
      await uploadNamed(packingListSampleFiles.clean);
      await screen.findByRole('table', { name: 'Package rows' });
      api.previewPackingList = () => Promise.resolve(writeRefusal(error));

      await userEvent.click(screen.getByRole('button', { name: 'Import' }));

      expect(await screen.findByText(error.message)).toBeInTheDocument();
      expect(screen.getByRole('table', { name: 'Package rows' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Gate pass' })).not.toBeInTheDocument();
    },
  );
});
