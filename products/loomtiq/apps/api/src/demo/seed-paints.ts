import { createBranch, createCompany, createOrganisation } from '@loomtiq/org';
import type { WriteCaller } from '@loomtiq/write';
import { plainDateIn } from '../business-date';
import { DEFAULT_EDITION, type Edition } from '../modules/edition';
import { buildModulePorts, type ModulePorts } from '../modules/ports';
import { demoSiteLedger, openSeedActor, type SeedDemoInput } from './seed';
import { commandCaller, orgDeps, type SeedActor } from './seed-context';
import { NUMBER_SERIES } from './seed-data';
import { seedNumberSeries } from './seed-documents';
import { seedPlaceRules, seedUnitsAndItems } from './seed-masters';
import { postOpeningStock } from './seed-issue';
import {
  paintsBranch,
  paintsCompany,
  paintsItems,
  paintsLocations,
  paintsOrganisation,
  paintsPlaceRules,
} from './seed-paints-data';
import { seedPaintsRecipes } from './seed-paints-recipes';
import { paintsRoles } from './seed-paints-roles';
import {
  createPackSizes,
  canLines,
  openPaintsMaterials,
  trackPaintsItems,
} from './seed-paints-stock';
import { seedRoles } from './seed-roles';

/** The industry whose pack this data uses. */
export const PAINTS_INDUSTRY_ID = 'paints';

/** The keys this seed needs. Stops naming each missing one. */
export const NEEDED_PAINTS_SEED_KEYS = [
  'master-data.organisation.save',
  'master-data.company.save',
  'master-data.branch.save',
  'master-data.item.view',
  'master-data.item.save',
  'access.roles.save',
  'inventory.location.save',
  'inventory.place-rule.save',
  'inventory.tracking-policy.save',
  'inventory.opening-balance.save',
  'production.recipe.save',
  'production.recipe.approve',
] as const;

export const PAINTS_NUMBER_SERIES = [
  ...NUMBER_SERIES,
  { documentType: 'production_order', template: 'PB-{seq:5}' },
] as const;

export interface SeedPaintsResult {
  readonly organisationId: string;
  readonly companyId: string;
  readonly branchId: string;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly itemIds: Readonly<Record<string, string>>;
  /** The pack sizes of the finished item, by code. */
  readonly variantIds: Readonly<Record<string, string>>;
  /** The business date at the branch that the seeded dates count from. */
  readonly businessDate: string;
}

function requirePaintsEdition(edition: Edition): Edition {
  const { industry } = edition;
  if (industry.id !== PAINTS_INDUSTRY_ID) {
    throw new Error(
      `The paints demo seed is for ${PAINTS_INDUSTRY_ID}, and this edition runs ${industry.id}. Nothing was written.`,
    );
  }
  return edition;
}

async function seedPlant(actor: SeedActor, sites: NonNullable<SeedDemoInput['sites']>) {
  const org = orgDeps(actor, sites);
  const organisation = await createOrganisation(org, { ...paintsOrganisation });
  const company = await createCompany(org, { ...paintsCompany });
  const branch = await createBranch(org, { ...paintsBranch, companyId: company.data.id });
  await seedNumberSeries({ actor, companyId: company.data.id, series: PAINTS_NUMBER_SERIES });
  return {
    organisationId: organisation.data.id,
    companyId: company.data.id,
    branchId: branch.data.id,
  };
}

async function seedMasters(input: {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
}) {
  const { itemIds, locationIds } = await seedUnitsAndItems({
    ...input,
    locations: paintsLocations,
    items: paintsItems,
    suppliers: [],
  });
  await trackPaintsItems({ caller: input.caller, itemIds });
  await seedPlaceRules({ ...input, locationIds, rules: paintsPlaceRules });
  await seedRoles({ ...input, roles: paintsRoles });
  return { itemIds, locationIds, variantIds: await createPackSizes({ ...input, itemIds }) };
}

/** Seeds one invented coatings company with its stock and published recipes (#1528). */
export async function seedPaints(input: SeedDemoInput): Promise<SeedPaintsResult> {
  const edition = requirePaintsEdition(input.edition ?? DEFAULT_EDITION);
  const actor = await openSeedActor(input, NEEDED_PAINTS_SEED_KEYS);
  const ports = input.ports ?? buildModulePorts({ ...actor, edition });
  const plant = await seedPlant(actor, input.sites ?? demoSiteLedger);
  const caller = await commandCaller(actor);
  const place = { actor, ports, caller, branchId: plant.branchId };
  const masters = await seedMasters(place);
  const businessDate = plainDateIn(paintsBranch.timeZone, (input.now ?? (() => new Date()))());
  const seeded = { ...place, ...masters, today: businessDate };
  await openPaintsMaterials(seeded);
  await postOpeningStock(seeded, canLines(seeded));
  await seedPaintsRecipes(seeded, masters.variantIds);
  return { ...plant, ...masters, businessDate };
}
