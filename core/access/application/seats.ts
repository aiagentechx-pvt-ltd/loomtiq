import { limitReached, planNotActive, release, reserve, usage } from '@loomtiq/entitlements';
import type { AppDatabase } from '@loomtiq/db';

/** The plan resource a signed-in person uses. One seat per person, whatever their scope (ADR-0019 E2). */
export const NAMED_USER = 'named-user';

/**
 * Refuses a full or suspended plan before anything is created, without taking the seat. The seat
 * itself is taken inside the write by `takeSeat`, under the plan row's lock, so two administrators
 * can never share the last one. This early read only keeps a refusal from leaving an IAM login behind.
 */
export async function assertSeatFree(
  tx: AppDatabase,
  productKey: string,
  today: string,
): Promise<void> {
  const plan = await usage(tx, productKey, today);
  if (plan.blocked && plan.state !== 'active') {
    throw planNotActive(NAMED_USER, plan.state);
  }
  const limit = plan.limits[NAMED_USER];
  const inUse = plan.inUse[NAMED_USER] ?? 0;
  if (limit !== undefined && inUse >= limit) {
    throw limitReached(NAMED_USER, limit, inUse);
  }
}

/** Takes the user's seat inside the caller's audited write. A user who already holds one keeps it. */
export async function takeSeat(
  tx: AppDatabase,
  seat: { productKey: string; userId: string; today: string },
): Promise<void> {
  await reserve(tx, {
    product: seat.productKey,
    kind: NAMED_USER,
    subject: seat.userId,
    today: seat.today,
  });
}

/**
 * Gives the seat back. The api host passes this as the deactivation hook, so an administrator's
 * deactivation and a Workforce exit release it in the same transaction as the deactivation.
 */
export async function releaseNamedUserSeat(
  tx: AppDatabase,
  productKey: string,
  userId: string,
): Promise<void> {
  await release(tx, { product: productKey, kind: NAMED_USER, subject: userId });
}
