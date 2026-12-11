import type { AppDatabase } from '@loomtiq/db';
import { findDeclaredPackages } from '../infra/declared-package-repository';
import { findExpectedHeader, findLinesOfExpected, findOrderLineHeads } from '../infra/read-queries';
import { notFound } from './errors';

/** Header, lines, order-line heads and declared packages for one expected receipt in scope. */
export async function expectedReceiptParts(tx: AppDatabase, id: string) {
  const receipt = await findExpectedHeader(tx, id);
  if (!receipt) {
    throw notFound('Expected receipt', id);
  }
  const lines = await findLinesOfExpected(tx, id);
  const heads = await findOrderLineHeads(
    tx,
    lines.map((line) => line.purchaseOrderLineId),
  );
  return {
    receipt,
    lines,
    heads,
    declared: await findDeclaredPackages(tx, [id]),
  };
}
