/** Keys the demo seed needs. Stops naming each missing one (HOST-2). */
export const NEEDED_SEED_KEYS = [
  'master-data.organisation.save',
  'master-data.company.save',
  'master-data.branch.save',
  'master-data.item.view',
  'master-data.item.save',
  'master-data.party.save',
  'access.roles.save',
  'inventory.location.save',
  'inventory.place-rule.save',
  'inventory.tracking-policy.save',
  'inventory.opening-balance.save',
  'inventory.unpack.save',
  'inventory.material-request.save',
  'purchasing.purchase-order.save',
  'purchasing.purchase-order.approve',
  'purchasing.expected-receipt.save',
  'purchasing.expected-receipt.edit',
  'purchasing.expected-receipt.cancel',
  'purchasing.supplier-terms.save',
  'gate.dock-door.save',
  'purchasing.goods-receipt.save',
  'inventory.receipt.save',
  'quality.request.save',
  'quality.inspection.save',
] as const;

/** Throws naming every missing key when the grant set is short of the seed's needs. */
export function assertNeededGrants(
  granted: ReadonlySet<string>,
  neededKeys: readonly string[],
): void {
  const missing = neededKeys.filter((key) => !granted.has(key));
  if (missing.length === 0) {
    return;
  }
  throw new Error(
    `The demo seed needs these grants first: ${missing.join(', ')}. Sign in once as the development owner, or pass a user that holds them.`,
  );
}
