import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants';
import { PayloadTooLargeException, type ArgumentsHost } from '@nestjs/common';
import { packingListErrors, supplierPortalErrors, supplierPortalPaths } from '@loomtiq/contracts';
import { SupplierPortalController } from '../api/supplier-portal.controller';
import { supplierCommitInput, supplierPreviewInput } from '../api/supplier-portal-support';
import { ImportFileSizeFilter } from '../api/packing-list-file-size.filter';
import type { PurchasingRequest } from '../api/request';
import { httpWriteFailure, WriteErrorFilter } from '../api/write-error.filter';
import { PurchasingRefusal } from '../application/errors';
import { idleDeps, verifiedAuth } from './idle-callers';

const supplierId = '0199b2a0-7c31-7abc-8def-0000000000a1';
const otherSupplierId = '0199b2a0-7c31-7abc-8def-0000000000a2';
const receiptId = '0199b2a0-7c31-7abc-8def-0000000000b1';
const orderId = '0199b2a0-7c31-7abc-8def-0000000000d1';

function requestOf(party: { id: string } | null): PurchasingRequest {
  return {
    accessPrincipal: {
      loginId: 'SUP-0001.asha',
      permissions: new Set(['purchasing.supplier-portal.view', 'purchasing.supplier-portal.save']),
      auth: verifiedAuth,
      activeBranchId: null,
      party,
    },
  };
}

const controller = new SupplierPortalController(idleDeps());
const staff = requestOf(null);
const upload = { buffer: Buffer.from('x') };

function routeOf(method: keyof typeof supplierPortalPaths): string {
  const handler = (SupplierPortalController.prototype as unknown as Record<string, unknown>)[
    method
  ];
  const own: string = Reflect.getMetadata(PATH_METADATA, handler as object);
  const prefix: string = Reflect.getMetadata(PATH_METADATA, SupplierPortalController);
  return `/v1/${prefix}/${own}`.replace(/:(\w+)/, '{$1}');
}

function filtersOf(method: string): unknown[] {
  const handler = (SupplierPortalController.prototype as unknown as Record<string, unknown>)[
    method
  ];
  return Reflect.getMetadata('__exceptionFilters__', handler as object) ?? [];
}

describe('the supplier portal routes', () => {
  it.each(Object.entries(supplierPortalPaths))(
    'SUP-U04 TC1 %s answers at exactly its supplierPortalPaths value',
    (method, path) => {
      expect(routeOf(method as keyof typeof supplierPortalPaths)).toBe(path);
    },
  );

  it('SUP-U04 TC1 a supplier named in the body is replaced by the signed-in supplier on preview and commit', () => {
    const body = {
      supplierId: otherSupplierId,
      expectedArrivalDate: '2026-12-10',
      vehicleRef: null,
      fileFormat: 'xlsx',
      decimalSeparator: '.',
      dateFormat: 'YYYY-MM-DD',
      mapping: { fields: {}, attributes: {} },
    };
    expect(supplierPreviewInput(body, supplierId)).toMatchObject({ supplierId });
    const commit = { ...body, commandId: '0199b2a0-7c31-7abc-8def-0000000000c1' };
    expect(supplierCommitInput(commit, supplierId)).toMatchObject({ supplierId });
  });

  it.each([
    ['home', () => controller.home(staff)],
    ['packingListTemplate', () => controller.packingListTemplate(staff, {} as never)],
    ['packingListPreview', () => controller.packingListPreview(staff, upload, '{}')],
    ['packingListCommit', () => controller.packingListCommit(staff, upload, '{}')],
    ['gatePassSheet', () => controller.gatePassSheet(staff, receiptId)],
    ['gatePassIssue', () => controller.gatePassIssue(staff, {})],
  ])(
    'SUP-U04 TC2 %s refuses a user with no supplier with 403 not_a_supplier_user',
    async (_n, call) => {
      const failure = await call().then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(PurchasingRefusal);
      expect(failure).toMatchObject({ refusalCode: supplierPortalErrors.notASupplierUser.code });
      if (failure instanceof PurchasingRefusal) {
        expect(httpWriteFailure(failure).status).toBe(403);
      }
    },
  );

  it('#1815 TC4 is closed to staff', async () => {
    await expect(controller.order(staff, orderId)).rejects.toMatchObject({
      refusalCode: supplierPortalErrors.notASupplierUser.code,
    });
  });

  it('SUP-U04 TC2 another purchasing refusal still answers 422', () => {
    const refusal = new PurchasingRefusal(supplierPortalErrors.supplierNotYours, []);
    expect(httpWriteFailure(refusal).status).toBe(422);
  });

  it('SUP-U04 TC2 the controller binds the write error filter', () => {
    const filters: unknown[] = Reflect.getMetadata(
      '__exceptionFilters__',
      SupplierPortalController,
    );
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });

  it.each(['packingListPreview', 'packingListCommit'])(
    'SUP-U04 TC4 %s refuses an upload over the size limit with packing_list_file_too_large',
    (method) => {
      const filter = filtersOf(method).find((f) => f instanceof ImportFileSizeFilter);
      expect(filter).toBeInstanceOf(ImportFileSizeFilter);
      const sent: { status?: number; body?: unknown } = {};
      const host = {
        switchToHttp: () => ({
          getResponse: () => ({
            status: (code: number) => {
              sent.status = code;
              return { json: (body: unknown) => (sent.body = body) };
            },
          }),
        }),
      } as unknown as ArgumentsHost;
      (filter as ImportFileSizeFilter).catch(new PayloadTooLargeException(), host);
      expect(sent.body).toMatchObject({ code: packingListErrors.fileTooLarge.code });
    },
  );
});
