import { permissionKey } from '@loomtiq/auth';
import {
  closeRestErrors,
  purchasingCommandErrors,
  type CloseExpectedReceiptRestInput,
  type RestClosureReasons,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import { unclaimedDue } from '../domain/line-difference';
import { goodsReceiptApprove } from '../domain/permissions';
import { checkLossTolerance } from '../domain/receipt-tolerance';
import { sumOpenClaims } from '../infra/claim-repository';
import {
  findConfirmedPartsOf,
  findDeclaredLinesOf,
  type ConfirmedPart,
} from '../infra/line-progress-facts';
import { findOrderLines, lockOrderLines } from '../infra/purchase-order-repository';
import { openQuantities } from './accepted-lines';
import { claimsTooMuch } from './claimed-shortage';
import { damagedOrWrongOfParts } from './closed-shortages';
import { invalid, refuseWith } from './errors';
import { readStillExpected, type StillExpectedLine } from './line-progress';

const APPROVE = permissionKey(goodsReceiptApprove);
const LINES = 'lines';

type Closing = Pick<CloseExpectedReceiptRestInput, 'expectedReceiptId' | 'lines'>;
type ClosedLine = Closing['lines'][number];

interface Closer {
  readonly granted: ReadonlySet<string>;
  readonly actorId: string;
}

const acceptRest = 'Accept this rest instead of claiming it.';

/** A line of the closing with what is stored about its rest. */
interface MatchedLine {
  readonly field: string;
  readonly decision: ClosedLine['decision'];
  readonly rest: StillExpectedLine;
}

/** A matched line with its order line, and what the parts recorded as damaged or wrong of it. */
interface JudgedLine extends MatchedLine {
  readonly orderLineId: string;
  readonly alreadyDamagedOrWrong: string;
}

function isRestOf(rest: StillExpectedLine, line: ClosedLine): boolean {
  return (
    compareDecimal(rest.stillExpected, line.quantity.value) === 0 &&
    rest.unit === line.quantity.unit
  );
}

/** The closing names each line that still expects something, with all that it expects, and no other. */
function matchRests(
  lines: readonly ClosedLine[],
  stored: readonly StillExpectedLine[],
): MatchedLine[] {
  const rests = new Map(
    stored
      .filter((line) => compareDecimal(line.stillExpected, '0') > 0)
      .map((line) => [line.expectedReceiptLineId, line]),
  );
  const matched = lines.map((line, index) => {
    const lineId = line.expectedReceiptLineId.toLowerCase();
    const rest = rests.get(lineId);
    const field = `${LINES}.${index}`;
    if (!rest || !isRestOf(rest, line)) {
      const { value, unit } = line.quantity;
      const expected = rest ? `${rest.stillExpected} ${rest.unit}` : 'nothing';
      return refuseWith(
        closeRestErrors.restDoesNotMatch,
        `${field}.quantity`,
        `line ${lineId}: ${value} ${unit} closed, ${expected} still expected`,
      );
    }
    rests.delete(lineId);
    return { field, decision: line.decision, rest };
  });
  const [leftOut] = rests.values();
  if (leftOut) {
    refuseWith(
      closeRestErrors.restDoesNotMatch,
      LINES,
      `line ${leftOut.expectedReceiptLineId}: ${leftOut.stillExpected} ${leftOut.unit} still expected, not closed`,
    );
  }
  return matched;
}

function assertReasonsKnown(lines: readonly ClosedLine[], reasons: RestClosureReasons['rows']) {
  const codes = new Set(reasons.map((reason) => reason.code));
  lines.forEach(({ reasonCode }, index) => {
    if (!codes.has(reasonCode)) {
      refuseWith(closeRestErrors.restReasonUnknown, `${LINES}.${index}.reasonCode`, reasonCode);
    }
  });
}

function keptOpen(part: ConfirmedPart, orderLineId: string): boolean {
  return compareDecimal(part.byOrderLine.get(orderLineId)?.keptOpenValue ?? '0', '0') > 0;
}

/**
 * The people who left something of the order line open: who last saved and who confirmed a part that
 * kept it open (ADR-0025, amendment of 25 Dec 2026, R6). The rest is the sum of what the parts kept,
 * so each of them is barred, also when a later part brought some of it. When no part kept it open,
 * every part left the line out, so the people of every part are barred.
 */
function peopleWhoLeftOpen(orderLineId: string, parts: readonly ConfirmedPart[]): Set<string> {
  const keeping = parts.filter((part) => keptOpen(part, orderLineId));
  const barred = keeping.length > 0 ? keeping : parts;
  return new Set(barred.flatMap((part) => [part.confirmedBy, part.lastSavedBy]));
}

/** The rest is added to all that the parts lost of the line, short, damaged or wrong. */
function isBeyondTolerance({ rest, alreadyDamagedOrWrong }: JudgedLine): boolean {
  const { declared, closed: alreadyClosed, stillExpected: closing } = rest;
  const loss = { declared, alreadyClosed, closing, alreadyDamagedOrWrong, damagedOrWrong: '0' };
  return checkLossTolerance(loss).needsApproval;
}

function assertSecondPerson(
  { field, rest, alreadyDamagedOrWrong }: JudgedLine,
  barred: ReadonlySet<string>,
  closer: Closer,
): void {
  const { expectedReceiptLineId, declared, closed, stillExpected, unit } = rest;
  const detail = `line ${expectedReceiptLineId}: ${stillExpected} ${unit} closed after ${closed}, ${alreadyDamagedOrWrong} damaged or wrong, ${declared} declared`;
  if (!closer.granted.has(APPROVE)) {
    refuseWith(purchasingCommandErrors.approvalRequired, field, detail);
  }
  if (barred.has(closer.actorId)) {
    refuseWith(purchasingCommandErrors.samePersonApproval, field, detail);
  }
}

/** The order line of each line of the expected receipt, by the id of that line. */
async function orderLinesOf(
  tx: AppDatabase,
  expectedReceiptId: string,
): Promise<ReadonlyMap<string, string>> {
  const declared = await findDeclaredLinesOf(tx, expectedReceiptId);
  return new Map(declared.map((line) => [line.id, line.purchaseOrderLineId]));
}

/**
 * Refuses to claim a rest that earlier claims of the order line ask for already (ADR-0025, C5). Holds
 * the order lines, as the confirm does, so two claims for the same goods are judged one after the other.
 */
async function assertRestsClaimable(
  tx: AppDatabase,
  lines: readonly JudgedLine[],
  branchId: string,
): Promise<void> {
  const orderLineIds = lines.map(({ orderLineId }) => orderLineId);
  await lockOrderLines(tx, orderLineIds);
  const open = await openQuantities(tx, await findOrderLines(tx, branchId, orderLineIds));
  const openClaims = await sumOpenClaims(tx, orderLineIds);
  for (const { field, orderLineId, rest } of lines) {
    const { stillExpected: claimed, unit } = rest;
    const openClaimed = openClaims.get(orderLineId) ?? '0';
    const claimable = unclaimedDue(claimed, {
      open: open.get(orderLineId) ?? '0',
      openClaims: openClaimed,
    });
    if (compareDecimal(claimed, claimable) > 0) {
      const refusal = claimsTooMuch({ claimed, claimable, openClaimed, unit, advice: acceptRest });
      throw invalid(`${field}.decision`, refusal);
    }
  }
}

/**
 * Checks that a closing takes all that is still expected, for reasons of the edition, and that the
 * right person closes. Beyond the tolerance that is a second person: otherwise keeping a shortage
 * open and closing it later would be a way round the approval of the confirm. The caller holds the
 * expected receipt.
 */
export async function assertRestClosable(
  tx: AppDatabase,
  closing: Closing & { branchId: string; reasons: RestClosureReasons['rows'] },
  closer: Closer,
): Promise<{ neededApproval: boolean }> {
  const { lines } = await readStillExpected(tx, closing.expectedReceiptId);
  const matched = matchRests(closing.lines, lines);
  assertReasonsKnown(closing.lines, closing.reasons);
  const parts = await findConfirmedPartsOf(tx, closing.expectedReceiptId);
  const orderLines = await orderLinesOf(tx, closing.expectedReceiptId);
  const judged = matched.map((line): JudgedLine => {
    const lineId = line.rest.expectedReceiptLineId;
    const orderLineId = orderLines.get(lineId);
    if (orderLineId === undefined) {
      throw new Error(`Expected receipt line ${lineId} has progress but is not declared.`);
    }
    const alreadyDamagedOrWrong = damagedOrWrongOfParts(parts, orderLineId);
    return { ...line, orderLineId, alreadyDamagedOrWrong };
  });
  await assertRestsClaimable(
    tx,
    judged.filter(({ decision }) => decision === 'claim'),
    closing.branchId,
  );
  const beyond = judged.filter(isBeyondTolerance);
  for (const line of beyond) {
    assertSecondPerson(line, peopleWhoLeftOpen(line.orderLineId, parts), closer);
  }
  return { neededApproval: beyond.length > 0 };
}
