import { supplierPortalErrors } from '@loomtiq/contracts';
import { previewPackingList } from '../application/packing-list-preview';
import { readPackingListTemplate } from '../application/packing-list-template';
import { assertOwnReceipt, assertOwnSupplier, submitterOf } from '../application/supplier-party';
import { idleReader } from './idle-callers';

const supplierA = '0199b2a0-7c31-7abc-8def-0000000000a1';
const supplierB = '0199b2a0-7c31-7abc-8def-0000000000b2';
const supplierCaller = idleReader(supplierA);
const previewPayload = {
  supplierId: supplierB,
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
};

describe('a supplier user acts only for its own supplier', () => {
  it('SUP-U02 TC1 records a supplier submitter when a supplier is set and a buyer otherwise', () => {
    expect(submitterOf(supplierA)).toBe('supplier');
    expect(submitterOf(null)).toBe('buyer');
    expect(submitterOf(undefined)).toBe('buyer');
  });

  it('SUP-U02 TC2 refuses another supplier by name and lets its own and staff through', () => {
    expect(() => assertOwnSupplier(supplierA, supplierB)).toThrow(
      expect.objectContaining({
        refusalCode: supplierPortalErrors.supplierNotYours.code,
        fields: [
          expect.objectContaining({
            field: 'supplierId',
            message: expect.stringContaining(supplierB),
          }),
        ],
      }),
    );
    expect(() => assertOwnSupplier(supplierA, supplierA)).not.toThrow();
    expect(() => assertOwnSupplier(null, supplierB)).not.toThrow();
    expect(() => assertOwnSupplier(undefined, supplierB)).not.toThrow();
  });

  it('SUP-U02 TC2 refuses the template for another supplier before any read', async () => {
    await expect(
      readPackingListTemplate(supplierCaller, { supplierId: supplierB }),
    ).rejects.toMatchObject({ refusalCode: supplierPortalErrors.supplierNotYours.code });
  });

  it('SUP-U02 TC2 refuses the preview for another supplier before the file is read', async () => {
    await expect(
      previewPackingList(supplierCaller, {
        payload: previewPayload,
        fileBytes: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toMatchObject({ refusalCode: supplierPortalErrors.supplierNotYours.code });
  });

  it('SUP-U02 TC3 refuses a receipt of another supplier by its id and lets its own and staff through', () => {
    const receipt = { id: '0199b2a0-7c31-7abc-8def-0000000000c3', supplierId: supplierB };
    expect(() => assertOwnReceipt(supplierA, receipt)).toThrow(
      expect.objectContaining({
        refusalCode: supplierPortalErrors.supplierNotYours.code,
        fields: [
          expect.objectContaining({
            field: 'expectedReceiptId',
            message: expect.stringContaining(receipt.id),
          }),
        ],
      }),
    );
    expect(() => assertOwnReceipt(supplierB, receipt)).not.toThrow();
    expect(() => assertOwnReceipt(null, receipt)).not.toThrow();
    expect(() => assertOwnReceipt(undefined, receipt)).not.toThrow();
  });
});
