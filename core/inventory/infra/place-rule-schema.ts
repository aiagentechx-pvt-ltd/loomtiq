import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, text, unique, uuid } from 'drizzle-orm/pg-core';
import { inventoryCommandLimits } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { inventory, location } from './schema';

/**
 * The zone and capacity of one place (ADR-0034 D1, D4), at most one row per place. A null setting
 * leaves that side open. `zone_key` matches the pack topic `place-zones`. `capacity_units` is a
 * whole count of outermost handling units. The standard `version` is the row version.
 */
export const placeRule = inventory.table(
  'place_rule',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    locationId: uuid('location_id').notNull(),
    zoneKey: text('zone_key'),
    capacityUnits: integer('capacity_units'),
  },
  (table) => [
    unique('place_rule_tenant_id_uk').on(table.tenantId, table.id),
    unique('place_rule_tenant_location_uk').on(table.tenantId, table.locationId),
    foreignKey({
      name: 'place_rule_location_fk',
      columns: [table.tenantId, table.branchId, table.locationId],
      foreignColumns: [location.tenantId, location.branchId, location.id],
    }).onDelete('restrict'),
    index('place_rule_tenant_branch_idx').on(table.tenantId, table.branchId),
    check(
      'place_rule_zone_key_chk',
      sql`${table.zoneKey} is null or ${table.zoneKey} ~ '^[a-z0-9_]{1,${sql.raw(String(inventoryCommandLimits.codeLength))}}$'`,
    ),
    check(
      'place_rule_capacity_chk',
      sql`${table.capacityUnits} is null or ${table.capacityUnits} > 0`,
    ),
  ],
);
