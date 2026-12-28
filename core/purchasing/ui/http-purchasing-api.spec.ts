import { describe, expect, it, vi } from 'vitest';
import {
  orderImportErrors,
  gatePassErrors,
  gatePassPaths,
  orderImportPaths,
  packageIssueErrors,
  packageIssuePaths,
  packageWeightErrors,
  packageWeightPaths,
  packingListErrors,
  purchasingCommandErrors,
  purchasingCommandPaths,
  purchasingImportPaths,
  purchasingReadPaths,
  waitingReadPaths,
  type ConfirmGoodsReceiptInput,
  type DiscardGoodsReceiptDraftInput,
  type SaveExpectedReceiptInput,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import { sampleGatePassCode, sampleGatePassResult, sampleGatePassSheet } from './gate-pass-sample';
import { httpPurchasingApi } from './http-purchasing-api';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { MemoryPurchasingReadApi } from './memory-purchasing-read-api';
import { packingListSampleFiles } from './packing-list-sample';
import { orderImportSampleFiles } from './memory-packing-list';
import type { PurchasingApi } from './purchasing-read-api';
import {
  purchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';

const commandId = '0199b2a0-7c31-7abc-8def-000000000080';
const goodsReceiptId = '0199b2a0-7c31-7abc-8def-000000000081';

const saveCommand: SaveGoodsReceiptDraftInput = {
  commandId,
  supplierId: receivingSampleIds.supplier,
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  deliveryNoteRef: null,
  vehicleRef: null,
  goodsReceiptId: null,
  expectedVersion: null,
  photoFileIds: [],
  lines: [
    {
      lineId: null,
      purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
      countedQuantity: { value: '100.000', unit: 'PCS' },
      toLocationId: receivingSampleIds.location,
      lot: null,
      units: [],
      discrepancies: [],
    },
  ],
};

const confirmCommand: ConfirmGoodsReceiptInput = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000082',
  businessDate: '2026-12-01',
  goodsReceiptId,
  expectedVersion: 1,
};

const discardCommand: DiscardGoodsReceiptDraftInput = {
  commandId: '0199b2a0-7c31-7abc-8def-000000000083',
  goodsReceiptId,
  expectedVersion: 1,
  reason: 'Wrong delivery',
};

const receiptResult = {
  commandId,
  goodsReceiptId,
  version: 1,
  status: 'draft' as const,
  movementId: null,
  shortLifeWarnings: [],
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http purchasing api', () => {
  it('PUR-T06 TC1 reads the board and documents from the contract paths', async () => {
    const board = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 2 });
    const { expectedReceipt, purchaseOrder } = purchasingReceivingSample;
    const memory = new MemoryPurchasingApi({
      currentUserId: receivingSamplePeople.counter.id,
    });
    const saved = await memory.saveGoodsReceiptDraft(saveCommand);
    expect(saved.ok).toBe(true);
    if (!saved.ok) {
      return;
    }
    const goodsReceipt = await memory.goodsReceipt(saved.receipt.goodsReceiptId);
    expect(goodsReceipt).not.toBeNull();

    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: board }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: expectedReceipt }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: purchaseOrder }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: goodsReceipt }));

    const api = httpPurchasingApi(fetchImpl);
    expect((await api.inboundBoard({ pageSize: 2, stage: 'expected' })).rows).toHaveLength(2);
    expect((await api.expectedReceipt(expectedReceipt.id))?.number).toBe('ER-0001');
    expect((await api.purchaseOrder(purchaseOrder.id))?.number).toBe('PO-0001');
    expect((await api.goodsReceipt(saved.receipt.goodsReceiptId))?.status).toBe('draft');

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${purchasingReadPaths.inboundBoard}?pageSize=2&stage=expected`,
    );
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      purchasingReadPaths.expectedReceipt.replace(
        '{expectedReceiptId}',
        encodeURIComponent(expectedReceipt.id),
      ),
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(
      purchasingReadPaths.purchaseOrder.replace(
        '{purchaseOrderId}',
        encodeURIComponent(purchaseOrder.id),
      ),
    );
    expect(fetchImpl.mock.calls[3]?.[0]).toBe(
      purchasingReadPaths.goodsReceipt.replace(
        '{goodsReceiptId}',
        encodeURIComponent(saved.receipt.goodsReceiptId),
      ),
    );
  });

  it('PUR-T06 TC1 rejects a failed read and a body that fails the schema', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { id: 'not-a-uuid' } }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.inboundBoard({ pageSize: 2 })).rejects.toThrow();
    await expect(api.purchaseOrder(receivingSampleIds.purchaseOrder)).rejects.toThrow();
    expect(await api.expectedReceipt('missing')).toBeNull();
  });

  it('#73 reads package labels from the contract path and returns null on 404', async () => {
    const labels = {
      expectedReceiptNumber: 'ER-0001',
      supplier: {
        id: receivingSampleIds.supplier,
        code: 'SUP-001',
        name: 'First Supplier',
      },
      labels: [
        {
          id: '0199b2a0-7c31-7abc-8def-0b0000000001',
          packageCode: 'PKG-0001',
          label: 'P-01',
          number: 1,
          total: 1,
          lotCode: 'L-1',
          item: { id: receivingSampleIds.item, code: 'ITEM-001', name: 'Sample item' },
          quantity: { value: '100.000', unit: 'PCS' },
        },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: labels }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.packageLabels(receivingSampleIds.expectedReceipt)).resolves.toEqual(labels);
    expect(await api.packageLabels('missing')).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      purchasingReadPaths.packageLabels.replace(
        '{expectedReceiptId}',
        encodeURIComponent(receivingSampleIds.expectedReceipt),
      ),
    );
  });

  it('PUR-T01d TC1 reads the inbound summary from the contract path', async () => {
    const summary = {
      businessDate: '2026-12-09',
      expectedToday: 2,
      overdue: 1,
      unloading: 3,
      openGoodsReceipts: 4,
      openWithDiscrepancies: 1,
      unloadingAverageMinutes: 20,
      activeTotal: 9,
      nextSevenDaysTotal: 5,
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: summary }));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.inboundSummary()).resolves.toEqual(summary);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(purchasingReadPaths.inboundSummary);
  });

  it('PUR-T01d TC1 rejects a failed summary and a body with a negative count', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          businessDate: '2026-12-09',
          expectedToday: -1,
          overdue: 0,
          unloading: 0,
          openGoodsReceipts: 0,
          openWithDiscrepancies: 0,
          unloadingAverageMinutes: null,
          activeTotal: 0,
          nextSevenDaysTotal: 0,
        },
      }),
    );

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.inboundSummary()).rejects.toThrow('The inbound summary could not be loaded.');
    await expect(api.inboundSummary()).rejects.toThrow();
  });

  it('#122 TC6 reads the waiting status with the expectedReceiptIds query and parses the page', async () => {
    const status = purchasingReceivingSample.waitingStatus;
    const otherId = '0199b2a0-7c31-7abc-8def-000000000090';
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [status] } }));

    const page = await httpPurchasingApi(fetchImpl).waitingStatus([
      receivingSampleIds.expectedReceipt,
      otherId,
    ]);

    expect(page.rows[0]?.amount).toEqual({ amount: '550.00', currency: 'BDT' });
    const query = new URLSearchParams({
      expectedReceiptIds: `${receivingSampleIds.expectedReceipt},${otherId}`,
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${waitingReadPaths.status}?${query.toString()}`);
  });

  it('#122 TC7 rejects a waiting status that fails the schema, naming the field', async () => {
    const status = { ...purchasingReceivingSample.waitingStatus, waitingSeconds: -1 };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [status] } }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.waitingStatus([receivingSampleIds.expectedReceipt])).rejects.toThrow(
      /waitingSeconds/,
    );
    await expect(api.waitingStatus([receivingSampleIds.expectedReceipt])).rejects.toThrow(
      'The waiting status could not be loaded.',
    );
  });

  it('RCV-T15 TC5 reads the packages and the weight reasons from the contract paths', async () => {
    const rows = purchasingReceivingSample.receivedPackages;
    const reasons = purchasingReceivingSample.packageWeightReasons;
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { goodsReceiptId, rows, reasonsMissing: 1 } }),
    );
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: reasons } }));
    fetchImpl.mockResolvedValueOnce(reply({}, 404));

    const api = httpPurchasingApi(fetchImpl);
    const packages = await api.receivedPackages(goodsReceiptId);
    const reasonList = await api.packageWeightReasons();
    const missing = await api.receivedPackages(goodsReceiptId);

    expect(packages?.rows).toHaveLength(5);
    expect(packages?.reasonsMissing).toBe(1);
    expect(reasonList.rows[0]?.code).toBe('moisture');
    expect(missing).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      packageWeightPaths.packages.replace('{goodsReceiptId}', goodsReceiptId),
    );
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(packageWeightPaths.reasons);
  });

  it('RCV-T16 TC3 posts a weighing to the contract path and returns the refusal as a failure', async () => {
    const weighing = {
      commandId,
      goodsReceiptId,
      packageId: purchasingReceivingSample.receivedPackages[3]?.packageId ?? '',
      weighingId: '0199b2a0-7c31-7abc-8def-000000000090',
      result: 'within',
    };
    const command = {
      commandId,
      businessDate: '2026-12-01',
      goodsReceiptId,
      packageId: weighing.packageId,
      grossWeight: { value: '30.1', unit: 'KGM' },
      reasonCode: null,
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: weighing }));
    fetchImpl.mockResolvedValueOnce(reply({ ...packageWeightErrors.weightUnitDiffers }, 422));

    const api = httpPurchasingApi(fetchImpl);
    const recorded = await api.recordPackageWeight(command);
    const refused = await api.recordPackageWeight(command);

    expect(recorded).toEqual({ ok: true, weighing });
    expect(refused).toMatchObject({ ok: false, failure: { code: 'weight_unit_differs' } });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      packageWeightPaths.record.replace('{goodsReceiptId}', goodsReceiptId),
    );
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(command));
  });

  it('#1751 TC2 posts a flag to the contract path, and an answer that is no judgement throws', async () => {
    const issue = {
      commandId,
      goodsReceiptId,
      packageId: purchasingReceivingSample.receivedPackages[1]?.packageId ?? '',
      issueId: '0199b2a0-7c31-7abc-8def-000000000091',
    };
    const command = {
      commandId,
      goodsReceiptId,
      packageId: issue.packageId,
      reasonCode: 'torn',
      photoFileIds: [],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: issue }));
    fetchImpl.mockResolvedValueOnce(reply({ ...packageIssueErrors.reasonUnknown }, 422));
    fetchImpl.mockResolvedValueOnce(reply({}, 502));

    const api = httpPurchasingApi(fetchImpl);

    expect(await api.flagPackageIssue(command)).toEqual({ ok: true, issue });
    expect(await api.flagPackageIssue(command)).toMatchObject({
      ok: false,
      failure: { code: 'package_issue_reason_unknown' },
    });
    await expect(api.flagPackageIssue(command)).rejects.toThrow();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      packageIssuePaths.flag.replace('{goodsReceiptId}', goodsReceiptId),
    );
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(command));
  });

  it('#1751 TC3 reads the package issue reasons from the contract path', async () => {
    const rows = purchasingReceivingSample.packageIssueReasons;
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows } }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));

    const api = httpPurchasingApi(fetchImpl);

    expect(await api.packageIssueReasons()).toEqual({ rows });
    await expect(api.packageIssueReasons()).rejects.toThrow(
      'The package issue reasons could not be loaded.',
    );
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(packageIssuePaths.reasons);
  });

  it('PUR-T06 TC2 posts save, confirm and discard to the contract paths', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: receiptResult }));
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { ...receiptResult, status: 'confirmed', movementId: goodsReceiptId } }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: { ...receiptResult, status: 'discarded', commandId: discardCommand.commandId },
      }),
    );

    const api = httpPurchasingApi(fetchImpl);
    expect(await api.saveGoodsReceiptDraft(saveCommand)).toEqual({
      ok: true,
      receipt: receiptResult,
    });
    expect(await api.confirmGoodsReceipt(confirmCommand)).toEqual({
      ok: true,
      receipt: { ...receiptResult, status: 'confirmed', movementId: goodsReceiptId },
    });
    expect(await api.discardGoodsReceiptDraft(discardCommand)).toEqual({
      ok: true,
      receipt: { ...receiptResult, status: 'discarded', commandId: discardCommand.commandId },
    });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(purchasingCommandPaths.goodsReceiptDraft);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(saveCommand);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      purchasingCommandPaths.confirmGoodsReceipt.replace(
        '{goodsReceiptId}',
        encodeURIComponent(goodsReceiptId),
      ),
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(
      purchasingCommandPaths.discardGoodsReceiptDraft.replace(
        '{goodsReceiptId}',
        encodeURIComponent(goodsReceiptId),
      ),
    );
  });

  it('PUR-T06 TC2 returns a structured failure for 409 and 422, and rejects a network error', async () => {
    const fieldFailure = {
      code: purchasingCommandErrors.approvalRequired.code,
      message: purchasingCommandErrors.approvalRequired.message,
      fields: [{ field: 'lines.0', message: purchasingCommandErrors.approvalRequired.message }],
    };
    const samePerson = {
      code: purchasingCommandErrors.samePersonApproval.code,
      message: purchasingCommandErrors.samePersonApproval.message,
      fields: [
        { field: 'goodsReceiptId', message: purchasingCommandErrors.samePersonApproval.message },
      ],
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply(fieldFailure, 409));
    fetchImpl.mockResolvedValueOnce(reply(samePerson, 422));
    fetchImpl.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const api = httpPurchasingApi(fetchImpl);
    expect(await api.confirmGoodsReceipt(confirmCommand)).toEqual({
      ok: false,
      failure: fieldFailure,
    });
    expect(await api.saveGoodsReceiptDraft(saveCommand)).toEqual({
      ok: false,
      failure: samePerson,
    });
    await expect(api.discardGoodsReceiptDraft(discardCommand)).rejects.toThrow('Failed to fetch');
  });

  it('RCV-T13 TC5 reads the gate pass sheet and the code lookup from the contract paths', async () => {
    const sheet = sampleGatePassSheet(receivingSampleIds.expectedReceipt);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: sheet }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: sheet }));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));
    fetchImpl.mockResolvedValueOnce(reply({ code: 'WRITE-002', message: 'Not found.' }, 404));

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.gatePassSheet(receivingSampleIds.expectedReceipt)).resolves.toEqual(sheet);
    await expect(api.gatePassByCode(sampleGatePassCode)).resolves.toEqual(sheet);
    expect(await api.gatePassSheet('missing')).toBeNull();
    expect(await api.gatePassByCode('gp-a b')).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      gatePassPaths.sheet.replace(
        '{expectedReceiptId}',
        encodeURIComponent(receivingSampleIds.expectedReceipt),
      ),
    );
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `${gatePassPaths.lookup}?code=${encodeURIComponent(sampleGatePassCode)}`,
    );
    expect(fetchImpl.mock.calls[3]?.[0]).toBe(
      `${gatePassPaths.lookup}?code=${encodeURIComponent('gp-a b')}`,
    );
  });

  it('RCV-T13 TC5 rejects a sheet body the contract does not accept', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { lines: [] } }));
    await expect(
      httpPurchasingApi(fetchImpl).gatePassSheet(receivingSampleIds.expectedReceipt),
    ).rejects.toThrow();
  });

  it('RCV-T14 TC1 posts the issue command to the contract path and reads the pass it returns', async () => {
    const issued = sampleGatePassResult(commandId);
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: issued }));
    fetchImpl.mockResolvedValueOnce(reply(gatePassErrors.gatePassAlreadyIssued, 422));
    const command = {
      commandId,
      businessDate: '2026-12-10',
      expectedReceiptId: receivingSampleIds.expectedReceipt,
      vehicleRef: 'VEH-0001',
      driverName: 'Driver One',
      sealRef: null,
    };

    const api = httpPurchasingApi(fetchImpl);
    await expect(api.issueGatePass(command)).resolves.toEqual({ ok: true, result: issued });
    const refused = await api.issueGatePass(command);

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(gatePassPaths.issue);
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(command));
    expect(refused.ok).toBe(false);
  });

  it('PUR-T06 TC3 fits the purchasing api port', () => {
    const api: PurchasingApi = httpPurchasingApi();
    expect(typeof api.inboundBoard).toBe('function');
    expect(typeof api.saveGoodsReceiptDraft).toBe('function');
  });

  it('PUR-T01e TC4 joins stages with commas in the query string', async () => {
    const board = await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 2 });
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: board }));

    const api = httpPurchasingApi(fetchImpl);
    await api.inboundBoard({
      pageSize: 50,
      stages: ['expected', 'unloading', 'in_review'],
      search: 'PO-1',
      arrivalWindow: 'next_7_days',
    });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      '/v1/purchasing/inbound-board?pageSize=50&stages=expected%2Cunloading%2Cin_review&search=PO-1&arrivalWindow=next_7_days',
    );
  });
});

const packingListRequest = {
  supplierId: receivingSampleIds.supplier,
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'csv' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
  mapping: { fields: {}, attributes: {} },
  replaces: null,
};

function sampleFile(name: string): File {
  return new File(['a,b'], name, { type: 'text/csv' });
}

describe('http packing list client', () => {
  it('PUR-T10e TC1 downloads the template from the contract path as bytes', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response(new Uint8Array([80, 76]), { status: 200 }));

    const outcome = await httpPurchasingApi(fetchImpl).packingListTemplate({
      supplierId: receivingSampleIds.supplier,
    });

    expect(outcome.ok && new Uint8Array(outcome.bytes)).toEqual(new Uint8Array([80, 76]));
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${purchasingImportPaths.packingListTemplate}?supplierId=${receivingSampleIds.supplier}`,
    );
  });

  it('PUR-T10e TC1 sends the preview and the commit as multipart with the file part', async () => {
    const preview = await new MemoryPurchasingApi({ currentUserId: 'u' }).previewPackingList({
      request: packingListRequest,
      file: sampleFile(packingListSampleFiles.clean),
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const committed = { commandId, expectedReceiptId: goodsReceiptId, number: 'ER-0002' };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: preview.preview }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: committed }));
    const file = sampleFile('list.csv');

    const api = httpPurchasingApi(fetchImpl);
    const previewed = await api.previewPackingList({ request: packingListRequest, file });
    const result = await api.commitPackingList({
      request: { ...packingListRequest, commandId },
      file,
    });

    expect(previewed.ok && previewed.preview.readyCount).toBe(2);
    expect(result).toEqual({ ok: true, result: committed });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(purchasingImportPaths.packingListPreview);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(purchasingImportPaths.packingList);
    for (const call of fetchImpl.mock.calls) {
      const init = call[1];
      expect(init?.method).toBe('POST');
      expect(init?.headers).toBeUndefined();
      expect(init?.body).toBeInstanceOf(FormData);
      const form = init?.body instanceof FormData ? init.body : new FormData();
      expect(form.get('file')).toBeInstanceOf(File);
    }
    const commitForm = fetchImpl.mock.calls[1]?.[1]?.body;
    expect(commitForm instanceof FormData && JSON.parse(String(commitForm.get('payload')))).toEqual(
      { ...packingListRequest, commandId },
    );
  });

  it('PUR-T10e TC1 reads a failure with its code on all three methods', async () => {
    const failure = {
      code: packingListErrors.fileTooLarge.code,
      message: packingListErrors.fileTooLarge.message,
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockImplementation(() => Promise.resolve(reply(failure, 422)));

    const api = httpPurchasingApi(fetchImpl);
    const file = sampleFile('list.csv');
    expect(await api.packingListTemplate({ supplierId: receivingSampleIds.supplier })).toEqual({
      ok: false,
      failure,
    });
    expect(await api.previewPackingList({ request: packingListRequest, file })).toEqual({
      ok: false,
      failure,
    });
    expect(
      await api.commitPackingList({ request: { ...packingListRequest, commandId }, file }),
    ).toEqual({ ok: false, failure });
  });

  it.each([
    ['a gateway timeout', () => new Response('<html></html>', { status: 504 })],
    ['a server error with a code', () => reply({ code: 'WRITE-001', message: 'Failed.' }, 500)],
    [
      'a write rolled back for another one',
      () => reply({ code: 'write_conflict_retry', message: 'Not saved.' }, 409),
    ],
  ])('PUR-T10g TC4 does not call %s a refused import', async (_case, answer) => {
    const api = httpPurchasingApi(vi.fn<typeof fetch>().mockResolvedValue(answer()));

    await expect(
      api.commitPackingList({
        request: { ...packingListRequest, commandId },
        file: sampleFile('list.csv'),
      }),
    ).rejects.toBeInstanceOf(CommandNotJudgedError);
  });

  it('PUR-T10g TC4 reads a conflicting command id as a refused import', async () => {
    const failure = purchasingCommandErrors.idempotencyConflict;
    const api = httpPurchasingApi(vi.fn<typeof fetch>().mockResolvedValue(reply(failure, 409)));

    expect(
      await api.commitPackingList({
        request: { ...packingListRequest, commandId },
        file: sampleFile('list.csv'),
      }),
    ).toMatchObject({ ok: false, failure });
  });
});

const orderImportRequest = {
  sourceSystemKey: 'oms',
  fileFormat: 'csv' as const,
  decimalSeparator: '.' as const,
  dateFormat: 'YYYY-MM-DD' as const,
};

describe('http purchase order list and import client', () => {
  it('#291 TC1 uses the contract list path and parses the page schema', async () => {
    const page = await new MemoryPurchasingReadApi().purchaseOrders({ pageSize: 5 });
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: page }));
    fetchImpl.mockResolvedValueOnce(reply({}, 500));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [{ id: 'not-a-uuid' }] } }));

    const api = httpPurchasingApi(fetchImpl);
    expect(
      (await api.purchaseOrders({ pageSize: 5, status: 'confirmed', search: 'PO-1' })).rows,
    ).toHaveLength(page.rows.length);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${purchasingReadPaths.purchaseOrders}?pageSize=5&status=confirmed&search=PO-1`,
    );
    await expect(api.purchaseOrders({ pageSize: 5 })).rejects.toThrow(
      'The purchase orders could not be loaded.',
    );
    await expect(api.purchaseOrders({ pageSize: 5 })).rejects.toThrow();
  });

  it('#291 TC1 posts order import multipart on contract paths and reads failures', async () => {
    const preview = await new MemoryPurchasingApi({ currentUserId: 'u' }).previewOrderImport({
      request: orderImportRequest,
      file: sampleFile(orderImportSampleFiles.clean),
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const committed = {
      orders: [
        {
          orderNumber: 'PO-77',
          outcome: 'created' as const,
          purchaseOrderId: goodsReceiptId,
          number: 'PO-77',
          issue: null,
        },
      ],
    };
    const failure = {
      code: orderImportErrors.fileTooLarge.code,
      message: orderImportErrors.fileTooLarge.message,
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(new Response(new Uint8Array([79, 73]), { status: 200 }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: preview.preview }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: committed }));
    fetchImpl.mockResolvedValueOnce(reply(failure, 422));
    const file = sampleFile('orders.csv');
    const api = httpPurchasingApi(fetchImpl);

    const template = await api.orderImportTemplate();
    const previewed = await api.previewOrderImport({ request: orderImportRequest, file });
    const result = await api.commitOrderImport({ request: orderImportRequest, file });
    expect(template.ok && new Uint8Array(template.bytes)).toEqual(new Uint8Array([79, 73]));
    expect(previewed.ok && previewed.preview.readyCount).toBe(2);
    expect(result).toEqual({ ok: true, result: committed });
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      orderImportPaths.template,
      orderImportPaths.preview,
      orderImportPaths.commit,
    ]);
    for (const call of fetchImpl.mock.calls.slice(1, 3)) {
      const body = call[1]?.body;
      expect(call[1]?.method).toBe('POST');
      expect(body).toBeInstanceOf(FormData);
      expect(body instanceof FormData && body.get('file')).toBeInstanceOf(File);
      expect(body instanceof FormData && JSON.parse(String(body.get('payload')))).toEqual(
        orderImportRequest,
      );
    }
    expect(await api.orderImportTemplate()).toEqual({ ok: false, failure });
  });
});

const expectedReceiptId = receivingSampleIds.expectedReceipt;
const openLine = {
  purchaseOrder: { id: receivingSampleIds.purchaseOrder, number: 'PO-0001' },
  purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
  lineNumber: 1,
  item: { id: receivingSampleIds.item, code: 'ITEM-001', name: 'Sample item' },
  openQuantity: { value: '100', unit: 'H87' },
  declaredOnOtherExpectedReceipts: { value: '0', unit: 'H87' },
  unitDecimals: 0,
  expectedDate: null,
};
const saveExpectedCommand: SaveExpectedReceiptInput = {
  commandId,
  expectedReceiptId: null,
  expectedVersion: null,
  supplierId: receivingSampleIds.supplier,
  expectedArrivalDate: '2026-12-10',
  supplierDocumentRef: null,
  vehicleRef: null,
  replaces: null,
  source: null,
  lines: [
    {
      purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
      quantity: { value: '12', unit: 'H87' },
      supplierLotCode: null,
      units: [],
    },
  ],
};
const submitCommand = { commandId, expectedReceiptId: 'id/with space', expectedVersion: 1 };
const voidCommand = { ...submitCommand, reason: 'Wrong supplier' };
const expectedResult = { commandId, expectedReceiptId, version: 1 };
const openLinesQuery = { supplierId: receivingSampleIds.supplier, pageSize: 20 };
const receiptPath = '/v1/purchasing/expected-receipts';

describe('http expected receipt entry client', () => {
  it.each([
    {
      name: 'openOrderSuppliers',
      call: (api: PurchasingApi) => api.openOrderSuppliers(),
      path: '/v1/purchasing/open-order-lines/suppliers',
      answer: { rows: [purchasingReceivingSample.purchaseOrder.supplier] },
    },
    {
      name: 'openOrderLines',
      call: (api: PurchasingApi) => api.openOrderLines(openLinesQuery),
      path: `/v1/purchasing/open-order-lines?supplierId=${receivingSampleIds.supplier}&pageSize=20`,
      answer: { rows: [openLine], nextPageToken: null },
    },
    {
      name: 'packageTypes',
      call: (api: PurchasingApi) => api.packageTypes(),
      path: '/v1/purchasing/package-types',
      answer: { rows: [{ typeKey: 'box', label: 'Box', attributes: [] }] },
    },
  ])('#28 TC1 $name reads the contract path', async ({ call, path, answer }) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ ['data']: answer }));

    expect(await call(httpPurchasingApi(fetchImpl))).toEqual(answer);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(path);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBeUndefined();
  });

  it.each([
    {
      name: 'saveExpectedReceipt',
      call: (api: PurchasingApi) => api.saveExpectedReceipt(saveExpectedCommand),
      path: receiptPath,
      command: saveExpectedCommand,
    },
    {
      name: 'submitExpectedReceipt',
      call: (api: PurchasingApi) => api.submitExpectedReceipt(submitCommand),
      path: `${receiptPath}/id%2Fwith%20space/submit`,
      command: submitCommand,
    },
    {
      name: 'voidExpectedReceipt',
      call: (api: PurchasingApi) => api.voidExpectedReceipt(voidCommand),
      path: `${receiptPath}/id%2Fwith%20space/void`,
      command: voidCommand,
    },
  ])('#28 TC1 $name posts its command to the contract path', async ({ call, path, command }) => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: expectedResult }));

    expect(await call(httpPurchasingApi(fetchImpl))).toEqual({ ok: true, result: expectedResult });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(path);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual(command);
  });

  it.each([
    { status: 422, error: purchasingCommandErrors.tooManyDecimals },
    { status: 409, error: { code: 'WRITE-003', message: 'Your save was not applied.' } },
  ])('#28 TC2 returns a $status refusal with its fields', async ({ status, error }) => {
    const failure = { ...error, fields: [{ field: 'lines.0.quantity', message: error.message }] };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(reply(failure, status));

    expect(await httpPurchasingApi(fetchImpl).saveExpectedReceipt(saveExpectedCommand)).toEqual({
      ok: false,
      failure,
    });
  });

  it('#38 TC6 an answer that does not judge a command is not a refusal', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response('', { status: 504 })));
    const api = httpPurchasingApi(fetchImpl);

    await expect(api.saveExpectedReceipt(saveExpectedCommand)).rejects.toThrow('504');
    await expect(api.submitExpectedReceipt(submitCommand)).rejects.toThrow('504');
    await expect(api.voidExpectedReceipt(voidCommand)).rejects.toThrow('504');
  });

  it('#38 TC6 an id already used with other content is not a refusal', async () => {
    const conflict = purchasingCommandErrors.idempotencyConflict;
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(reply(conflict, 422)));

    await expect(
      httpPurchasingApi(fetchImpl).saveExpectedReceipt(saveExpectedCommand),
    ).rejects.toMatchObject({ outcome: 'alreadySaved' });
  });

  it('#28 TC2 throws a clear error when a read fails', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(reply({}, 500)));
    const api = httpPurchasingApi(fetchImpl);

    await expect(api.openOrderSuppliers()).rejects.toThrow(
      'The suppliers with open order lines could not be loaded.',
    );
    await expect(api.openOrderLines(openLinesQuery)).rejects.toThrow(
      'The open order lines could not be loaded.',
    );
    await expect(api.packageTypes()).rejects.toThrow('The package types could not be loaded.');
  });
});
