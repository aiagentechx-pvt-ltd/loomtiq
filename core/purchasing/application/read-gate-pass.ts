import {
  gatePassLookupQuerySchema,
  gatePassSheetSchema,
  type GatePassSheet,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findGatePassByCode, findGatePassByExpectedReceipt } from '../infra/gate-pass-queries';
import { notFound } from './errors';
import { expectedReceiptParts } from './expected-receipt-parts';
import {
  named,
  parseQuery,
  quantityOf,
  readInScope,
  type PurchasingReadCaller,
} from './read-support';

type Parts = Awaited<ReturnType<typeof expectedReceiptParts>>;
type StoredPass = NonNullable<Awaited<ReturnType<typeof findGatePassByExpectedReceipt>>>;

/** How many declared packages each expected-receipt line holds. */
function packageCountsByLine(packages: Parts['declared']['packages']) {
  const counts = new Map<string, number>();
  for (const stored of packages) {
    counts.set(stored.expectedReceiptLineId, (counts.get(stored.expectedReceiptLineId) ?? 0) + 1);
  }
  return counts;
}

function passView(pass: StoredPass) {
  return {
    gatePassId: pass.id,
    number: pass.number,
    passCode: pass.passCode,
    vehicleRef: pass.vehicleRef,
    driverName: pass.driverName,
    sealRef: pass.sealRef,
    issuedBy: { kind: pass.issuedByKind, id: pass.issuedById, name: pass.issuedByName },
    issuedAt: pass.issuedAt.toISOString(),
  };
}

/** The printable sheet of one expected receipt, in a fixed number of statements however many lines it has. */
async function sheetOf(
  caller: PurchasingReadCaller,
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<GatePassSheet> {
  const { receipt, lines, heads, declared } = await expectedReceiptParts(tx, expectedReceiptId);
  const items = await caller.ports.lookupItems(
    tx,
    heads.map((head) => head.itemId),
  );
  const suppliers = await caller.ports.lookupSuppliers(tx, [receipt.supplierId]);
  const countsByLine = packageCountsByLine(declared.packages);
  const pass = await findGatePassByExpectedReceipt(tx, expectedReceiptId);
  return gatePassSheetSchema.parse({
    expectedReceipt: {
      id: receipt.id,
      number: receipt.number,
      status: receipt.status,
      supplier: named(suppliers, receipt.supplierId),
      supplierDocumentRef: receipt.supplierDocumentRef,
      expectedArrivalDate: receipt.expectedArrivalDate,
      vehicleRef: receipt.vehicleRef,
    },
    lines: lines.map((line) => {
      const head = heads.find((entry) => entry.id === line.purchaseOrderLineId);
      if (!head) {
        throw new Error(`Order line ${line.purchaseOrderLineId} was not visible.`);
      }
      return {
        purchaseOrder: { id: head.orderId, number: head.orderNumber },
        lineNumber: head.lineNumber,
        item: named(items, head.itemId),
        lotCode: line.supplierLotCode,
        packageCount: countsByLine.get(line.id) ?? 0,
        quantity: quantityOf(line.quantityValue, line.quantityUnit),
      };
    }),
    packageCount: declared.packages.length,
    gatePass: pass ? passView(pass) : null,
  });
}

/** What the gate pass of an expected receipt shows; `gatePass` is null before it is issued. */
export function readGatePassSheet(
  caller: PurchasingReadCaller,
  expectedReceiptId: string,
): Promise<GatePassSheet> {
  return readInScope(caller, (tx) => sheetOf(caller, tx, expectedReceiptId));
}

/** The sheet of the pass a scanned code names; capitals and spaces are tolerated. */
export function readGatePassByCode(
  caller: PurchasingReadCaller,
  code: string,
): Promise<GatePassSheet> {
  const query = parseQuery(gatePassLookupQuerySchema, { code });
  return readInScope(caller, async (tx) => {
    const pass = await findGatePassByCode(tx, query.code);
    if (!pass) {
      throw notFound('Gate pass', query.code);
    }
    return sheetOf(caller, tx, pass.expectedReceiptId);
  });
}
