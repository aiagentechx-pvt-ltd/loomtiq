import { permissionKey } from '@loomtiq/auth';
import {
  purchasingCommandErrors,
  settledWithGoods,
  supplierClaimErrors,
  type SaveGoodsReceiptDraftInput,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import { goodsReceiptApprove } from '../domain/permissions';
import { findReplacements, type NewClaimReplacement } from '../infra/claim-replacement-repository';
import { findClaims, lockClaims, type ClaimRecord } from '../infra/claim-repository';
import { lotsOfOrderLine, type AcceptedLine } from './accepted-lines';
import { assertFitsOpen, assertGoodsAreOwed, takeOffClaim } from './claim-change';
import { invalid, notFound, refuseWith } from './errors';

const NOTHING = '0';
const claimOfAnotherLine = 'This claim is not for this order line.';
const settlingNeedsApproval =
  'the goods replace what was claimed earlier, and only a person with the approval right settles a claim';

type DraftLine = SaveGoodsReceiptDraftInput['lines'][number];

/** Adds up quantities that share a key. */
function sumByKey(entries: readonly (readonly [key: string, quantity: string])[]) {
  const sums = new Map<string, string>();
  for (const [key, quantity] of entries) {
    sums.set(key, addDecimal(sums.get(key) ?? NOTHING, quantity));
  }
  return sums;
}

/** Refuses goods for a claim that cannot be settled with them: too many goods, nothing open, or less open. */
function assertReplaceable(
  claim: ClaimRecord,
  quantity: { value: string; unit: string },
  field: string,
): void {
  assertGoodsAreOwed(claim, field);
  if (compareDecimal(claim.openValue, NOTHING) === 0) {
    refuseWith(supplierClaimErrors.claimNotOpen, field, claim.status);
  }
  assertFitsOpen(claim, quantity, field);
}

/**
 * Checks the claims that the lines of a save name, the lots of an order line taken together. The
 * claims are not held: the confirm checks them again.
 */
async function assertNamedClaimsFit(
  tx: AppDatabase,
  draft: { lines: readonly DraftLine[]; branchId: string },
): Promise<void> {
  const named = draft.lines.flatMap((line, lineIndex) =>
    (line.replacesClaims ?? []).map(({ claimId, quantity }, index) => ({
      claimId: claimId.toLowerCase(),
      quantity,
      orderLineId: line.purchaseOrderLineId,
      field: `lines.${lineIndex}.replacesClaims.${index}`,
    })),
  );
  if (named.length === 0) {
    return;
  }
  const claims = await findClaims(
    tx,
    named.map(({ claimId }) => claimId),
  );
  const replaced = sumByKey(named.map(({ claimId, quantity }) => [claimId, quantity.value]));
  for (const { claimId, quantity, orderLineId, field } of named) {
    const claim = claims.find(({ id }) => id === claimId);
    if (claim?.branchId !== draft.branchId || claim.purchaseOrderLineId !== orderLineId) {
      throw invalid(field, claimOfAnotherLine);
    }
    const value = replaced.get(claimId) ?? quantity.value;
    assertReplaceable(claim, { value, unit: quantity.unit }, field);
  }
}

/** The claims stored with a draft, each with the order line that it is for. */
async function storedReplacements(tx: AppDatabase, goodsReceiptId: string | null) {
  if (goodsReceiptId === null) {
    return [];
  }
  const stored = await findReplacements(tx, goodsReceiptId);
  const claims = await findClaims(
    tx,
    stored.map(({ supplierClaimId }) => supplierClaimId),
  );
  const orderLineOf = new Map(claims.map((claim) => [claim.id, claim.purchaseOrderLineId]));
  return stored.map((replacement) => ({
    ...replacement,
    purchaseOrderLineId: orderLineOf.get(replacement.supplierClaimId),
  }));
}

/**
 * What the goods of each line replace, by the line's place in the save. A client that names no
 * claims, such as the field app, leaves those of a stored line as they are, as it does the note. A
 * line that now counts another order line loses them.
 */
export async function replacementsOfDraft(
  tx: AppDatabase,
  draft: Pick<SaveGoodsReceiptDraftInput, 'goodsReceiptId' | 'lines'> & { branchId: string },
): Promise<NewClaimReplacement[][]> {
  await assertNamedClaimsFit(tx, draft);
  const stored = await storedReplacements(tx, draft.goodsReceiptId);
  return draft.lines.map(
    ({ lineId, purchaseOrderLineId, replacesClaims }) =>
      replacesClaims?.map(({ claimId, quantity }) => ({
        supplierClaimId: claimId,
        quantityValue: quantity.value,
      })) ??
      stored
        .filter(
          (replacement) =>
            replacement.goodsReceiptLineId === lineId &&
            replacement.purchaseOrderLineId === purchaseOrderLineId,
        )
        .map(({ supplierClaimId, quantityValue }) => ({ supplierClaimId, quantityValue })),
  );
}

/**
 * Refuses to settle more with the goods of an order line than this goods receipt accepts of it:
 * nothing, when it has no line for that order line.
 */
function assertGoodsSuffice(
  claims: readonly ClaimRecord[],
  replaced: ReadonlyMap<string, string>,
  receipt: { lines: readonly AcceptedLine[]; fieldOf: (claimId: string) => string },
): void {
  const toSettle = sumByKey(
    claims.map(({ id, purchaseOrderLineId }) => [purchaseOrderLineId, replaced.get(id) ?? NOTHING]),
  );
  for (const { id, purchaseOrderLineId, unit } of claims) {
    const settling = toSettle.get(purchaseOrderLineId) ?? NOTHING;
    const accepted = lotsOfOrderLine(receipt.lines, purchaseOrderLineId)
      .map((lot) => lot.accepted)
      .reduce(addDecimal, NOTHING);
    if (compareDecimal(settling, accepted) > 0) {
      refuseWith(
        supplierClaimErrors.receiptSettlesTooMuch,
        receipt.fieldOf(id),
        `${settling} ${unit} to settle, ${accepted} ${unit} accepted`,
      );
    }
  }
}

/**
 * Settles the claims that the lines of a goods receipt name, with its own goods, while it is
 * confirmed (ADR-0025, C6). The caller holds the goods receipt and its order lines, and judges
 * afterwards what can still be claimed.
 */
export async function settleReplacedClaims(
  tx: AppDatabase,
  confirm: {
    goodsReceiptId: string;
    lines: readonly AcceptedLine[];
    confirmer: { granted: ReadonlySet<string>; name: string };
    stamp: WriteStamp;
  },
): Promise<AuditedRow[]> {
  const { goodsReceiptId, lines, confirmer, stamp } = confirm;
  const replacements = await findReplacements(tx, goodsReceiptId);
  if (replacements.length === 0) {
    return [];
  }
  const fieldOf = (claimId: string) => {
    const named = replacements.find(({ supplierClaimId }) => supplierClaimId === claimId);
    const lineIndex = lines.findIndex(({ line }) => line.id === named?.goodsReceiptLineId);
    return `lines.${lineIndex}.replacesClaims`;
  };
  const replaced = sumByKey(
    replacements.map(({ supplierClaimId, quantityValue }) => [supplierClaimId, quantityValue]),
  );
  const claimIds = [...replaced.keys()];
  if (!confirmer.granted.has(permissionKey(goodsReceiptApprove))) {
    const [firstClaimId = ''] = claimIds;
    refuseWith(
      purchasingCommandErrors.approvalRequired,
      fieldOf(firstClaimId),
      settlingNeedsApproval,
    );
  }
  const claims = await lockClaims(tx, claimIds);
  const auditedRows: AuditedRow[] = [];
  for (const [claimId, value] of replaced) {
    const claim = claims.find(({ id }) => id === claimId);
    if (!claim) {
      throw notFound('Claim', claimId);
    }
    assertReplaceable(claim, { value, unit: claim.unit }, fieldOf(claimId));
  }
  assertGoodsSuffice(claims, replaced, { lines, fieldOf });
  for (const claim of claims) {
    const quantityValue = replaced.get(claim.id) ?? NOTHING;
    const entry = {
      kind: settledWithGoods,
      goodsReceiptId,
      quantityValue,
      enteredByName: confirmer.name,
    } as const;
    auditedRows.push((await takeOffClaim(tx, claim, { entry, stamp })).auditedRow);
  }
  return auditedRows;
}
