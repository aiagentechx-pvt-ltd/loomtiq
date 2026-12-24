import { PayloadTooLargeException } from '@nestjs/common';
import { AuthErrorCode } from '@loomtiq/auth';
import { packingListErrors, packingListLimits } from '@loomtiq/contracts';
import { writeXlsx } from '@loomtiq/migration';
import { ImportFileSizeFilter } from '../api/packing-list-file-size.filter';
import { previewPackingList } from '../application/packing-list-preview';
import type { PurchasingReadCaller } from '../application/read-support';

const payload = {
  supplierId: '0199b2a0-7c31-7abc-8def-000000000010',
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'xlsx' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
};
const caller = { activeBranchId: '0199b2a0-7c31-7abc-8def-000000000011' } as PurchasingReadCaller;

const packagesSheet = (headers: string[], rows: (string | null)[][]) =>
  writeXlsx([
    {
      name: 'Packages',
      headerBlock: [
        ['Supplier document number', 'PL-1'],
        ['Document date', '2026-12-01'],
      ],
      headers,
      rows,
    },
  ]);

describe('packing list preview refusals', () => {
  // The workbook library loads on first use, and a cold load is slow on a busy machine. Load it
  // here, under the hook's timeout, so no test's own timeout carries it.
  beforeAll(async () => {
    await writeXlsx([{ name: 'Warm-up', headers: ['Item code'], rows: [] }]);
  });

  it('PUR-T10b TC7 refuses a file over the byte limit and an unreadable workbook', async () => {
    await expect(
      previewPackingList(caller, {
        payload,
        fileBytes: new Uint8Array(packingListLimits.fileBytesMax + 1),
      }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.fileTooLarge.code });
    await expect(
      previewPackingList(caller, { payload, fileBytes: new Uint8Array([1, 2, 3]) }),
    ).rejects.toMatchObject({ refusalCode: packingListErrors.fileUnreadable.code });
  }, 30_000);

  it('PUR-T10b TC7 maps multer LIMIT_FILE_SIZE to packing_list_file_too_large', () => {
    const filter = new ImportFileSizeFilter(packingListErrors.fileTooLarge);
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    filter.catch(new PayloadTooLargeException('File too large'), {
      switchToHttp: () => ({ getResponse: () => ({ status }) }),
    } as never);
    expect(status).toHaveBeenCalledWith(422);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: packingListErrors.fileTooLarge.code,
        fields: [{ field: 'file', message: packingListErrors.fileTooLarge.message }],
      }),
    );
  });

  it('PUR-T10b TC9 refuses without an active branch', async () => {
    await expect(
      previewPackingList(
        { ...caller, activeBranchId: null },
        { payload, fileBytes: new Uint8Array([1]) },
      ),
    ).rejects.toMatchObject({ code: AuthErrorCode.outsideScope });
  });

  it('PUR-T10b TC6 refuses a missing required column and drops a stale mapping header', async () => {
    const body = await packagesSheet(['Purchase order', 'Item code'], [['PO-1', 'ITEM-A']]);
    const incomplete = await previewPackingList(caller, { payload, fileBytes: body });
    expect(incomplete.readyCount).toBe(0);
    expect(incomplete.rows.every((row) => row.outcome === 'refused')).toBe(true);
    expect(incomplete.rows[0]?.issues[0]?.code).toBe(packingListErrors.mappingIncomplete.code);
    expect(incomplete.suggestedMapping).not.toBeNull();

    const stale = await previewPackingList(caller, {
      payload: {
        ...payload,
        mapping: {
          fields: { quantity: 'Qty gone', purchaseOrderNumber: 'Purchase order' },
          attributes: {},
        },
      },
      fileBytes: body,
    });
    expect(stale.rows[0]?.issues[0]?.code).toBe(packingListErrors.mappingIncomplete.code);
  }, 30_000);

  it('#1326 TC4 refuses a packing list with two weight columns', async () => {
    const body = await packagesSheet(['Net weight', 'NET WEIGHT'], [['5', '6']]);

    await expect(previewPackingList(caller, { payload, fileBytes: body })).rejects.toMatchObject({
      fields: [{ field: 'file', message: expect.stringContaining('"Net weight", "NET WEIGHT"') }],
    });
  });

  it('PUR-T10b2 TC1 suggests quantity → Qty when that is the quantity header', async () => {
    const body = await packagesSheet(
      ['Purchase order', 'Item code', 'Package number', 'Package type', 'Qty', 'Unit'],
      [['PO-1', 'ITEM-A', 'P1', 'box', '10', 'MTR']],
    );
    const preview = await previewPackingList(caller, { payload, fileBytes: body });
    expect(preview.suggestedMapping?.fields.quantity).toBe('Qty');
    expect(preview.rows[0]?.issues[0]?.code).toBe(packingListErrors.mappingIncomplete.code);
  }, 30_000);

  it('#1312 TC7 gives the document date while the columns still wait for a mapping', async () => {
    const body = await packagesSheet(['Purchase order', 'Item code'], [['PO-1', 'ITEM-A']]);

    const preview = await previewPackingList(caller, { payload, fileBytes: body });

    expect(preview.supplierDocumentDate).toBe('2026-12-01');
  });
});
