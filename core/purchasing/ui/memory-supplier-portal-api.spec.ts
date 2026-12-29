import { describe, expect, it } from 'vitest';
import { gateCommandErrors, gatePassErrors, supplierPortalHomeSchema } from '@loomtiq/contracts';
import { MemorySupplierPortalApi } from './memory-supplier-portal-api';
import { packingListSampleFiles } from './packing-list-sample';
import {
  sampleSupplierPortalHome,
  sampleSupplierPortalOrder,
  supplierPortalSampleIds,
} from './supplier-portal-sample';

const commandId = '0199b2a0-7c31-7abc-8def-000000000090';

const packingList = {
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'csv' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
  replaces: null,
};

function file(name: string): File {
  return new File(['a,b'], name, { type: 'text/csv' });
}

const issueCommand = {
  commandId,
  businessDate: '2026-12-10',
  vehicleRef: 'VEH-0001',
  driverName: 'Driver One',
  sealRef: null,
};

describe('memory supplier portal api', () => {
  it('SUP-W01 TC1 answers the sample home as a copy that passes the C01 schema', async () => {
    const api = new MemorySupplierPortalApi();
    const home = await api.home();

    expect(supplierPortalHomeSchema.parse(home)).toEqual(sampleSupplierPortalHome());
    home.orders.length = 0;
    expect((await api.home()).orders).toHaveLength(2);
  });

  it('SUP-W01 TC1 previews and commits a packing list for the supplier the home names', async () => {
    const api = new MemorySupplierPortalApi();
    const clean = file(packingListSampleFiles.clean);

    const preview = await api.previewPackingList({ request: packingList, file: clean });
    const committed = await api.commitPackingList({
      request: { ...packingList, commandId },
      file: clean,
    });

    expect(preview.ok).toBe(true);
    expect(committed.ok && committed.result.commandId).toBe(commandId);
    expect((await api.packingListTemplate()).ok).toBe(true);
  });

  it('SUP-W01 TC1 reads and issues the gate pass of a shipment', async () => {
    const api = new MemorySupplierPortalApi();
    const expectedReceiptId = supplierPortalSampleIds.shipmentWithoutPass;

    const sheet = await api.gatePassSheet(expectedReceiptId);
    const issued = await api.issueGatePass({
      commandId,
      businessDate: '2026-12-10',
      expectedReceiptId,
      vehicleRef: 'VEH-0001',
      driverName: 'Driver One',
      sealRef: null,
    });

    expect(sheet?.expectedReceipt.id).toBe(expectedReceiptId);
    expect(issued.ok && issued.result.commandId).toBe(commandId);
    expect(await api.gatePassSheet('missing')).toBeNull();
  });

  it('SUP-W01 TC1 answers only for shipments of its home', async () => {
    const api = new MemorySupplierPortalApi();
    const missing = '0199b2a0-7c31-7abc-8def-000000000999';

    const refused = await api.issueGatePass({ ...issueCommand, expectedReceiptId: missing });

    expect(await api.gatePassSheet(missing)).toBeNull();
    expect(refused).toMatchObject({
      ok: false,
      failure: { code: gateCommandErrors.expectedReceiptNotFound.code },
    });
  });

  it('SUP-W01 TC1 refuses a gate pass on a draft shipment', async () => {
    const api = new MemorySupplierPortalApi();

    const refused = await api.issueGatePass({
      ...issueCommand,
      expectedReceiptId: supplierPortalSampleIds.shipmentDraft,
    });

    expect(refused).toMatchObject({
      ok: false,
      failure: { code: gatePassErrors.expectedReceiptNotSubmitted.code },
    });
  });

  it('SUP-W01 TC1 refuses a second gate pass and shows the first on the home', async () => {
    const api = new MemorySupplierPortalApi();
    const expectedReceiptId = supplierPortalSampleIds.shipmentWithoutPass;

    const first = await api.issueGatePass({ ...issueCommand, expectedReceiptId });
    const second = await api.issueGatePass({ ...issueCommand, expectedReceiptId });
    const shipment = (await api.home()).shipments.find(
      (entry) => entry.expectedReceipt.id === expectedReceiptId,
    );

    expect(second).toMatchObject({
      ok: false,
      failure: { code: gatePassErrors.gatePassAlreadyIssued.code },
    });
    expect(first.ok && shipment?.gatePass?.number).toBe(first.ok && first.result.number);
    expect(shipment?.gatePass?.gatePassId).toBe(first.ok && first.result.gatePassId);
  });

  it('#2123 TC6 reads a sample order with one priced line and one unpriced line', async () => {
    const api = new MemorySupplierPortalApi();
    const order = await api.order(supplierPortalSampleIds.orderPartlyReceived);
    const priced = order?.lines.filter((line) => line.unitPrice !== null) ?? [];
    const unpriced = order?.lines.filter((line) => line.unitPrice === null) ?? [];

    expect(order).toEqual(sampleSupplierPortalOrder());
    expect(priced).toHaveLength(1);
    expect(unpriced.length).toBeGreaterThan(0);
  });
});
