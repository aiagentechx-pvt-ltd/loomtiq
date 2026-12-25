import { shelfLifeErrors, type ReceiveCommand, type ShortLifeWarning } from '@loomtiq/contracts';
import { daysBetween } from '@loomtiq/periods';
import type { CommandSession } from '@loomtiq/write';
import { isShortLife } from '../domain/life-left';
import { findLots } from '../infra/lot-repository';
import { findLifeRulesForItems } from '../infra/tracking-policy-repository';
import { todayAfterDatedLot } from './branch-today';
import { lotIdOf } from './inbound-lots';
import { refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

type ReceiveSession = Pick<CommandSession<ReceiveCommand>, 'tx' | 'stamp' | 'input'>;

interface LifeCheckContext {
  readonly branchId: string;
  readonly ports: Pick<InventoryPorts, 'branchToday' | 'shelfLifeRules'>;
}

/** The lines whose lot has expired or has less life left than its item needs at receipt. */
async function shortLifeLines(
  session: ReceiveSession,
  context: LifeCheckContext,
  lotIds: readonly (string | null)[],
): Promise<ShortLifeWarning[]> {
  const { tx, input } = session;
  const lots = await findLots(tx, [...new Set(lotIds.flatMap((lotId) => lotId ?? []))]);
  const today = await todayAfterDatedLot(session, context.ports, {
    branchId: context.branchId,
    hasDatedLot: [...lots.values()].some((lot) => lot.expiryDate !== null),
  });
  if (today === null) {
    return [];
  }
  const lifeRules = await findLifeRulesForItems(
    tx,
    input.lines.map((line) => line.itemId),
  );
  return input.lines.flatMap((line, index) => {
    const lotId = lotIdOf(lotIds, index);
    const lot = lotId === null ? undefined : lots.get(lotId);
    const minimum = lifeRules.get(line.itemId)?.receiptMinimumLife ?? null;
    if (!lot || lot.expiryDate === null || !isShortLife(lot.expiryDate, today, minimum)) {
      return [];
    }
    const { code: lotCode, expiryDate } = lot;
    const daysLeft = daysBetween(today, expiryDate);
    return [{ lineNumber: index + 1, lotCode, expiryDate, daysLeft }];
  });
}

/**
 * Judges the life left of every lot received, on the branch's date (ADR-0038 D4). Where the tenant
 * refuses short life, a short line is refused whatever the command confirms. Otherwise it posts
 * only once the person confirmed it, and is returned as a warning.
 */
export async function checkLifeAtReceipt(
  session: ReceiveSession,
  context: LifeCheckContext,
  lotIds: readonly (string | null)[],
): Promise<ShortLifeWarning[]> {
  const shortLines = await shortLifeLines(session, context, lotIds);
  if (shortLines.length === 0) {
    return [];
  }
  const rules = await context.ports.shelfLifeRules?.(session.tx, {
    tenantId: session.stamp.tenantId,
    branchId: context.branchId,
    at: session.stamp.at,
  });
  for (const { lineNumber, lotCode, expiryDate, daysLeft } of shortLines) {
    const index = lineNumber - 1;
    const lotAndDaysLeft = `${lotCode}, ${expiryDate}, ${daysLeft} days left`;
    if (rules?.receiptShortLife === 'refuse') {
      refuseWith(
        shelfLifeErrors.receiptLifeTooShort,
        `lines.${index}.lot.expiryDate`,
        lotAndDaysLeft,
      );
    }
    if (session.input.lines[index]?.shortLifeConfirmed !== true) {
      refuseWith(
        shelfLifeErrors.receiptLifeTooShort,
        `lines.${index}.shortLifeConfirmed`,
        lotAndDaysLeft,
      );
    }
  }
  return shortLines;
}
