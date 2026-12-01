import { type CommandSession } from '@loomtiq/write';
import { locationTypeSchema } from '../domain/location-type';
import { checkMovementLine, coreMovementTypes, type MovementType } from '../domain/movement-type';
import { findInspectionRequired } from '../infra/tracking-policy-repository';
import type { InventoryPorts } from './ports';

type ReceiveLine = ReceiveCommand['lines'][number];

const RECEIPT_KEY = 'receipt';

export interface ReceiptContext {
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

function receiptMovementType(): MovementType {
  const found = coreMovementTypes.find((type) => type.key === RECEIPT_KEY);
  if (!found) {
    throw new Error(`The core movement types have no "${RECEIPT_KEY}" type.`);
  }
  return found;
}

async function prepareLine(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
  placed: { line: ReceiveLine; index: number; supplierLocationId: string },
  const { line, index, supplierLocationId } = placed;
  const field = `lines.${index}`;
  if (line.lot !== undefined || line.handlingUnit !== undefined) {
  }
    to: {
      locationId: target.id,
      locationType: locationTypeSchema.parse(target.locationType),
    },
    reasonCode: null,
    sourceDocumentType: input.sourceDocument?.type ?? null,
  });
  if (problem) {
  }
    variantId: line.variantId,
    branchId: context.branchId,
  });
}

/** Posts the whole receipt in the command's transaction: keys, ledger, then balances. */
export async function postReceipt(
  session: CommandSession<ReceiveCommand>,
  context: ReceiptContext,
): Promise<PostedReceipt> {
  const supplierLocationId = await ensureVirtualLocation(session.tx, session.stamp, {
    branchId: context.branchId,
    type: 'supplier',
  });
  for (const [index, line] of session.input.lines.entries()) {
  }
  return posted;
}
