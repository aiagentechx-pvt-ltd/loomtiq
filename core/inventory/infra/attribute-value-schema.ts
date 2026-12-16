import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, text, uuid } from 'drizzle-orm/pg-core';
import { inventoryCommandLimits, stockAttributeSources } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { attributeValueTypes } from '../domain/tracking-pack';
import { handlingUnit } from './handling-unit-schema';
import { checkInList, inventory, lot } from './schema';

const attributeCodePattern = `'^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$'`;

interface AttributeValueColumns {
  valueType: SQLWrapper;
  valueText: SQLWrapper;
  valueDecimal: SQLWrapper;
  valueUnit: SQLWrapper;
  valueDate: SQLWrapper;
  valueBool: SQLWrapper;
}

/** Text and enumerated share `value_text`. A decimal is the number and its unit. */
function attributeValueColumnsMatch(table: AttributeValueColumns): SQL {
  return sql`(
    ${table.valueType} in ('text', 'enumerated')
    and ${table.valueText} is not null
    and ${table.valueDecimal} is null
    and ${table.valueUnit} is null
    and ${table.valueDate} is null
    and ${table.valueBool} is null
  ) or (
    ${table.valueType} = 'decimal'
    and ${table.valueText} is null
    and ${table.valueDecimal} is not null
    and ${table.valueUnit} is not null
    and ${table.valueDate} is null
    and ${table.valueBool} is null
  ) or (
    ${table.valueType} = 'date'
    and ${table.valueText} is null
    and ${table.valueDecimal} is null
    and ${table.valueUnit} is null
    and ${table.valueDate} is not null
    and ${table.valueBool} is null
  ) or (
    ${table.valueType} = 'boolean'
    and ${table.valueText} is null
    and ${table.valueDecimal} is null
    and ${table.valueUnit} is null
    and ${table.valueDate} is null
    and ${table.valueBool} is not null
  )`;
}

/**
 * One typed attribute value on a lot or a handling unit. Append-only: a later
 * value is a new row. Exactly one of lot and handling unit is set. The
 * handling-unit foreign key on `handling_unit`.
 */
export const attributeValue = inventory.table(
  'attribute_value',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    lotId: uuid('lot_id'),
    /** This tenant's handling unit (`attribute_value_handling_unit_fk`). */
    handlingUnitId: uuid('handling_unit_id'),
    attributeCode: text('attribute_code').notNull(),
    valueType: text('value_type').notNull(),
    valueText: text('value_text'),
    valueDecimal: quantityColumn('value_decimal'),
    valueUnit: text('value_unit'),
    valueDate: date('value_date', { mode: 'string' }),
    valueBool: boolean('value_bool'),
    source: text('source').notNull(),
    reasonCode: text('reason_code'),
  },
  (table) => [
    foreignKey({
      name: 'attribute_value_lot_fk',
      columns: [table.tenantId, table.lotId],
      foreignColumns: [lot.tenantId, lot.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'attribute_value_handling_unit_fk',
      columns: [table.tenantId, table.handlingUnitId],
      foreignColumns: [handlingUnit.tenantId, handlingUnit.id],
    }).onDelete('restrict'),
    index('attribute_value_tenant_lot_idx').on(table.tenantId, table.lotId),
    index('attribute_value_tenant_handling_unit_idx').on(table.tenantId, table.handlingUnitId),
    index('attribute_value_tenant_code_decimal_idx').on(
      table.tenantId,
      table.attributeCode,
      table.valueDecimal,
    ),
    index('attribute_value_tenant_code_text_idx').on(
      table.tenantId,
      table.attributeCode,
      table.valueText,
    ),
    check(
      'attribute_value_code_chk',
      sql`${table.attributeCode} ~ ${sql.raw(attributeCodePattern)}`,
    ),
    check('attribute_value_type_chk', checkInList(sql`${table.valueType}`, attributeValueTypes)),
    check('attribute_value_source_chk', checkInList(sql`${table.source}`, stockAttributeSources)),
    check(
      'attribute_value_subject_chk',
      sql`num_nonnulls(${table.lotId}, ${table.handlingUnitId}) = 1`,
    ),
    check('attribute_value_columns_chk', attributeValueColumnsMatch(table)),
    check(
      'attribute_value_unit_chk',
      sql`${table.valueUnit} is null or ${table.valueType} = 'decimal'`,
    ),
  ],
);
