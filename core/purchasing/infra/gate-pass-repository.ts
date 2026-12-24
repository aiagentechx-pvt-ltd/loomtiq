import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { submitterKinds } from '@loomtiq/contracts';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { gatePass } from './gate-pass-schema';

/** Unique index: one gate pass per expected receipt. */
export const GATE_PASS_EXPECTED_RECEIPT_INDEX = 'gate_pass_expected_receipt_uidx';

/** One gate pass per number in a tenant. */
export const GATE_PASS_NUMBER_INDEX = 'gate_pass_tenant_number_uidx';

export interface NewGatePass {
  branchId: string;
  expectedReceiptId: string;
  number: string;
  passCode: string;
  vehicleRef: string;
  driverName: string;
  sealRef: string | null;
  issuedBy: { kind: (typeof submitterKinds)[number]; id: string; name: string };
  /** Its instant is the time of issue. */
  stamp: WriteStamp;
}

/** Writes one pass for an expected receipt and returns its id. */
export async function insertGatePass(tx: AppDatabase, pass: NewGatePass): Promise<string> {
  const id = uuidv7();
  await tx.insert(gatePass).values({
    ...stampInsert({ ...pass.stamp, version: 1 }),
    id,
    branchId: pass.branchId,
    expectedReceiptId: pass.expectedReceiptId,
    number: pass.number,
    passCode: pass.passCode,
    vehicleRef: pass.vehicleRef,
    driverName: pass.driverName,
    sealRef: pass.sealRef,
    issuedByKind: pass.issuedBy.kind,
    issuedById: pass.issuedBy.id,
    issuedByName: pass.issuedBy.name,
    issuedAt: pass.stamp.at,
  });
  return id;
}
