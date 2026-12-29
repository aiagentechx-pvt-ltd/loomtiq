import { bootstrapOwnersOf, grantedKeysOf } from '@loomtiq/access';
import { withTenantTransaction, type AppDatabase } from '@loomtiq/db';
import { reserve, release } from '@loomtiq/entitlements';
import { readItemFeed } from '@loomtiq/master-data';
import {
  createBranch,
  createCompany,
  createOrganisation,
  orgScopeResolver,
  type SiteLedger,
} from '@loomtiq/org';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import { assertNeededGrants, NEEDED_SEED_KEYS } from './grants';
import {
  NUMBER_SERIES,
  RESET_MESSAGE,
  demoBranch,
  demoCompany,
  demoItems,
  demoLocations,
  demoOrganisation,
  demoPlaceRules,
  demoRoles,
  demoSuppliers,
} from './seed-data';
import { DEFAULT_EDITION, type Edition } from '../modules/edition';
import { buildModulePorts, type ModulePorts } from '../modules/ports';
import { PRODUCT_KEY, SITE_RESOURCE } from '../plan-resources';
import { commandCaller, freshCatalogue, orgDeps, type SeedActor } from './seed-context';
import { demoBusinessDate, seedNumberSeries, seedOrdersAndReceipts } from './seed-documents';
import { trackDemoItems, seedFinishedGoods } from './seed-finished-goods';
import { seedOpeningStockAndRequests } from './seed-issue';
import { seedReceivedRolls, type ReceivedRollsSeedInput } from './seed-received-rolls';
import { seedPlaceRules, seedUnitsAndItems } from './seed-masters';
import { seedRoles } from './seed-roles';
import { demoReceivedRollOrder } from './seed-roll-data';
import { seedSampledInspection } from './seed-sampling';

/** The industry whose items, units and standards this data uses. */
export const SEED_INDUSTRY_ID = 'apparel';

/** The edition given, when this seed's data fits it; otherwise the seed stops (ADR-0035 Q6). */
function requireSeedEdition(edition: Edition): Edition {
  const { industry } = edition;
  if (industry.id !== SEED_INDUSTRY_ID) {
    throw new Error(
      `The demo seed is for ${SEED_INDUSTRY_ID}, and this edition runs ${industry.id}. Nothing was written.`,
    );
  }
  return edition;
}

/** Same site ledger the api host wires for OrgModule (HOST-2). */
export const demoSiteLedger: SiteLedger = {
  reserve: async (tx, branchId, today) => {
    await reserve(tx, { product: PRODUCT_KEY, kind: SITE_RESOURCE, subject: branchId, today });
  },
  release: async (tx, branchId) => {
    await release(tx, { product: PRODUCT_KEY, kind: SITE_RESOURCE, subject: branchId });
  },
};

export interface SeedDemoInput {
  readonly db: AppDatabase;
  readonly catalogue?: ReturnType<typeof freshCatalogue>;
  readonly resolver?: ScopeResolver;
  readonly sites?: SiteLedger;
  readonly ports?: ModulePorts;
  /** The edition the deployment runs. Left out, the default one, whatever `EDITION` holds. */
  readonly edition?: Edition;
  readonly tenantId: string;
  readonly userId: string;
  /** When set, skips reading grants from access (unit tests). */
  readonly granted?: ReadonlySet<string>;
  readonly actorLabel?: string;
  /** The clock the demo dates are counted from; unit tests fix it. */
  readonly now?: () => Date;
}

export interface SeedDemoResult {
  readonly tenantId: string;
  readonly userId: string;
  readonly organisationId: string;
  readonly companyId: string;
  readonly branchId: string;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly itemIds: Readonly<Record<string, string>>;
  /** Supplier ids by supplier code. */
  readonly supplierIds: Readonly<Record<string, string>>;
  /** The business date at the branch that the seeded document dates count from. */
  readonly businessDate: string;
  readonly purchaseOrderIds: readonly string[];
  /** The deliveries still to receive; the ones the seed received itself are not among them. */
  readonly expectedReceiptIds: readonly string[];
  readonly materialRequestIds: readonly string[];
}

/** Builds the write context from the signed-in demo user's real grants and seeds the demo. */
export async function seedDemo(input: SeedDemoInput): Promise<SeedDemoResult> {
  const edition = requireSeedEdition(input.edition ?? DEFAULT_EDITION);
  const actor = await openSeedActor(input, NEEDED_SEED_KEYS);
  const ports = input.ports ?? buildModulePorts({ ...actor, edition });
  const sites = input.sites ?? demoSiteLedger;

  const org = orgDeps(actor, sites);
  const organisation = await createOrganisation(org, { ...demoOrganisation });
  const company = await createCompany(org, { ...demoCompany });
  const branch = await createBranch(org, { ...demoBranch, companyId: company.data.id });

  await seedNumberSeries({ actor, companyId: company.data.id, series: NUMBER_SERIES });
  const caller = await commandCaller(actor);
  const masters = await seedDemoMasters({ actor, ports, caller, branchId: branch.data.id });
  const businessDate = demoBusinessDate((input.now ?? (() => new Date()))());
  const stockSeedInput = {
    ports,
    caller,
    branchId: branch.data.id,
    itemIds: masters.itemIds,
    locationIds: masters.locationIds,
    today: businessDate,
  };
  const issueDemo = await seedOpeningStockAndRequests(stockSeedInput);
  await seedFinishedGoods({ ...stockSeedInput, actor });
  const documents = await seedDocuments({
    actor,
    ports,
    caller,
    branchId: branch.data.id,
    companyId: company.data.id,
    ...masters,
    today: businessDate,
  });

  return {
    tenantId: input.tenantId,
    userId: input.userId,
    organisationId: organisation.data.id,
    companyId: company.data.id,
    branchId: branch.data.id,
    locationIds: masters.locationIds,
    itemIds: masters.itemIds,
    supplierIds: masters.supplierIds,
    businessDate,
    purchaseOrderIds: documents.purchaseOrderIds,
    expectedReceiptIds: documents.expectedReceiptIds,
    materialRequestIds: issueDemo.materialRequestIds,
  };
}

async function seedDemoMasters(input: {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
}) {
  const masters = await seedUnitsAndItems({
    ...input,
    locations: demoLocations,
    items: demoItems,
    suppliers: demoSuppliers,
  });
  await trackDemoItems(input.caller, masters.itemIds);
  await seedPlaceRules({ ...input, locationIds: masters.locationIds, rules: demoPlaceRules });
  await seedRoles({ ...input, roles: demoRoles });
  return masters;
}

/** The deliveries still to receive first, then the two the seed receives itself. */
async function seedDocuments(input: ReceivedRollsSeedInput) {
  const { purchaseOrderIds, expectedReceiptIds } = await seedOrdersAndReceipts(input);
  const rollOrderId = await seedReceivedRolls({ ...input, order: demoReceivedRollOrder });
  const sampledOrderId = await seedSampledInspection(input);
  return {
    purchaseOrderIds: [...purchaseOrderIds, rollOrderId, sampledOrderId],
    expectedReceiptIds,
  };
}

/**
 * Resolves the single development bootstrap owner across IAM organisations, or
 * uses `--tenant-id` / `--user-id` when both are set.
 */
export async function resolveSeedActor(input: {
  readonly db: AppDatabase;
  readonly organisationIds: () => Promise<readonly string[]>;
  readonly tenantId?: string;
  readonly userId?: string;
}): Promise<{ tenantId: string; userId: string }> {
  if (input.tenantId && input.userId) {
    return { tenantId: input.tenantId, userId: input.userId };
  }
  if (input.tenantId || input.userId) {
    throw new Error('Pass both --tenant-id and --user-id, or neither.');
  }

  const found: { tenantId: string; userId: string }[] = [];
  for (const tenantId of await input.organisationIds()) {
    const owners = await withTenantTransaction(
      input.db,
      { tenantId, userId: tenantId, branchIds: [], companyIds: [] },
      (tx) => bootstrapOwnersOf(tx),
    );
    for (const owner of owners) {
      found.push({ tenantId: owner.tenantId, userId: owner.userId });
    }
  }
  if (found.length === 0) {
    throw new Error(
      'No development owner was found. Sign in once as the demo user, or pass --tenant-id and --user-id.',
    );
  }
  if (found.length > 1) {
    throw new Error(
      `Expected one development owner, found ${found.length}. Pass --tenant-id and --user-id.`,
    );
  }
  const only = found[0];
  if (!only) {
    throw new Error('No development owner was found.');
  }
  return only;
}

/** Who the seed writes as. It stops when a needed right is missing or the tenant has items. */
export async function openSeedActor(
  input: SeedDemoInput,
  neededKeys: readonly string[],
): Promise<SeedActor> {
  const catalogue = input.catalogue ?? freshCatalogue();
  const resolver = input.resolver ?? orgScopeResolver(input.db);
  const auth: VerifiedAuthContext = {
    tenantId: input.tenantId,
    userId: input.userId,
    assignment: { level: 'corporate' },
  };
  const granted =
    input.granted ??
    (await withScopedTransaction(input.db, auth, resolver, (tx) =>
      grantedKeysOf(tx, input.userId),
    ));
  assertNeededGrants(granted, neededKeys);

  const alreadySeeded = await readItemFeed(
    { db: input.db, auth, resolver, granted },
    { pageSize: 1 },
  );
  if (alreadySeeded.rows.length > 0) {
    throw new Error(RESET_MESSAGE);
  }

  const actorLabel = input.actorLabel ?? input.userId;

  return { db: input.db, catalogue, resolver, auth, granted, actorLabel };
}
