import { count } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser, type SeededTenant, type SeededUser, type TestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition, type WriteCaller } from '@loomtiq/write';
import { applyItemChange, locationPath, permissions, receiveStockCommand } from '../../index';
import type { EnteredUnits, EntryDecimals } from '../../application/ports';
import { readBalances } from '../../infra/balance-repository';
import { insertLocation } from '../../infra/location-repository';
import type { outboxEvent } from '../../infra/outbox-schema';
import type { balance, movement, movementLine, stockKey } from '../../infra/schema';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

let database: TestDatabase | null = null;

/** Each spec file calls `useTestDatabase()` itself and hands the result here. */
export function useFixtureDatabase(current: TestDatabase): void {
  database = current;
}

function db(): TestDatabase {
  if (!database) {
    throw new Error('Call useFixtureDatabase(useTestDatabase()) at the top of the spec file.');
  }
  return database;
}
const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const GRANTED = new Set([
  'inventory.receipt.save',
  'inventory.put-away.save',
  'inventory.transfer.save',
  'inventory.status-change.save',
  'inventory.issue-production.save',
  'inventory.return-production.save',
  'inventory.issue-general.save',
  'inventory.ship.save',
  'inventory.scrap.save',
  'inventory.adjustment.save',
  'inventory.opening-balance.save',
  'inventory.production.save',
  'inventory.reversal.save',
  'inventory.location.save',
  'inventory.place-rule.save',
  'inventory.tracking-policy.save',
  'inventory.material-request.save',
  'inventory.material-request.cancel',
]);

export const unitCodeOf = new Map<string, string>();

/** The branch's date in every test that does not set its own. */
export const FIXTURE_TODAY = '2026-12-03';

export const ports = {
  /** No branch is connected and no unit is in the tenant's list, so the standard table decides. */
  entryDecimals: async (_tx: unknown, { unitCodes }: EnteredUnits) =>
    new Map<string, EntryDecimals>(unitCodes.map((code) => [code, { kind: 'not_listed' }])),
  unitCodes: async (_tx: unknown, ids: readonly string[]) =>
    new Map(
      ids.flatMap((id) => (unitCodeOf.has(id) ? [[id, unitCodeOf.get(id) ?? ''] as const] : [])),
    ),
  companyOfBranch: async (_tx: unknown, id: string) => {
    const branch = home().branches.find((candidate) => candidate.id === id);
    if (!branch) {
      throw new Error(`The fixture has no branch ${id}.`);
    }
    return branch.companyId;
  },
  /** Fixed, so that no test depends on the day it runs. */
  branchToday: async () => FIXTURE_TODAY,
  trackingDefinitions: () => ({ attributes: [], handlingUnitTypes: [] }),
  /** Knows nobody, so a movement keeps the name stored on it. */
  personNames: async () => new Map<string, string>(),
};

/** The home company's number series for material requests, as `MR-00001`. */
export async function seedMaterialRequestSeries(): Promise<void> {
  await seedMaterialRequestSeriesAt(0);
}

// Request numbers are unique per tenant, so each company's series needs its own prefix.
const seriesPrefixByBranch = ['MR', 'MB'] as const;

/** The `material_request` number series for the company of one of the home tenant's branches. */
export async function seedMaterialRequestSeriesAt(branchIndex: 0 | 1): Promise<void> {
  const user = clerk();
  const companyId = home().branches[branchIndex]?.companyId ?? '';
  await asUser(db(), user, (tx) =>
    saveSeries(tx, {
      tenantId: user.tenantId,
      actorId: user.id,
      companyId,
      documentType: 'material_request',
      prefix: seriesPrefixByBranch[branchIndex],
      template: `${seriesPrefixByBranch[branchIndex]}-{seq:5}`,
    }),
  );
}

const home = (): SeededTenant => homeTenant(db());
export const clerk = (): SeededUser => home().users.corporate;
export const branchId = (index: 0 | 1 = 0) => tenantBranchId(home(), index);

export async function seedItem(options: { unit: string; decimals?: number; active?: boolean }) {
  const item = sampleItem({
    code: `ITEM-${uuidv7().slice(-6)}`,
    baseDecimals: options.decimals ?? 3,
    active: options.active ?? true,
  });
  unitCodeOf.set(item.baseUnitId, options.unit);
  await asUser(db(), clerk(), (tx) =>
    applyItemChange({
      tx,
      tenantId: clerk().tenantId,
      change: { item, variant: sampleVariant(item.id) },
    }),
  );
  return item.id;
}

/**
 * Numbers the seeded places, so no two share a path. Named by the end of an id, two collided in a run
 * of INV-T23 TC6 (#18). A whole id would pass the 40-character limit on a code.
 */
let seededLocations = 0;

export async function seedLocation(type: string, onBranch: 0 | 1 = 0) {
  const id = uuidv7();
  seededLocations += 1;
  const code = `${type}-${String(seededLocations).padStart(4, '0')}`;
  await asUser(db(), clerk(), (tx) =>
    insertLocation(tx, {
      id,
      branchId: branchId(onBranch),
      parentId: null,
      locationType: type,
      code,
      name: type,
      path: locationPath(null, code),
      tenantId: clerk().tenantId,
      actorId: clerk().id,
      at: new Date(),
    }),
  );
  return id;
}

export async function callerOf(
  user: SeededUser,
  granted: ReadonlySet<string> = GRANTED,
): Promise<WriteCaller> {
  const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
  return {
    db: db().app,
    catalogue,
    resolver: db().resolver,
    auth,
    granted,
    scope: await db().resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

export async function countRows(
  table:
    typeof movement | typeof balance | typeof stockKey | typeof movementLine | typeof outboxEvent,
) {
  const [row] = await asUser(db(), clerk(), (tx) => tx.select({ total: count() }).from(table));
  return row?.total ?? 0;
}

export async function balanceOf(stockKeyId: string) {
  const [row] = await asUser(db(), clerk(), (tx) => readBalances(tx, [stockKeyId]));
  return row?.onHand;
}

export function qty(value: string, unit: string) {
  return { value, unit };
}

export async function runCommand<Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: unknown,
  granted?: ReadonlySet<string>,
) {
  return executeCommand(await callerOf(clerk(), granted), command, body);
}

export async function receiveStockAt(
  itemId: string,
  toLocationId: string,
  quantity: { value: string; unit: string; onBranch?: 0 | 1 },
) {
  const { onBranch = 0, ...entered } = quantity;
  return runCommand(receiveStockCommand({ branchId: branchId(onBranch), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-01',
    sourceDocument: null,
    lines: [{ itemId, variantId: null, quantity: entered, toLocationId }],
  });
}
