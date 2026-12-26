import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  type PgColumn,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  dockDoorStatuses,
  dockSlotStatuses,
  gateCheckKeys,
  gateStopStatuses,
  inventoryReadLimits,
  type DockDoorStatus,
  type DockSlotStatus,
  type GateStopStatus,
} from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';

/**
 * Postgres schema gate: vehicles at the gate.
 * Ids of other modules (expected receipt) are checked ids, not foreign keys.
 */
export const gate = moduleSchema('gate');

/** Named so gate-in can tell this violation from any other unique one. */
export const EXPECTED_RECEIPT_ON_SITE_INDEX = 'gate_visit_expected_receipt_on_site_uidx';

/** Named so a hold can tell this violation: the expected receipt already has an open stop. */
export const OPEN_STOP_FOR_RECEIPT_INDEX = 'gate_stop_expected_receipt_open_uidx';

/** Named so a let-in can tell this violation: the stop already became a visit. */
export const VISIT_OF_STOP_INDEX = 'gate_visit_gate_stop_uidx';

/** Named so a save can tell this violation: the branch already has a door with this code. */
export const DOCK_DOOR_CODE_INDEX = 'gate_dock_door_code_uidx';

/** Named so giving a door can tell this violation: another vehicle is on it. */
export const DOOR_ONE_VEHICLE_INDEX = 'gate_visit_door_one_vehicle_uidx';

/** Named so a booking can tell this violation: the expected receipt already has an open slot. */
export const OPEN_SLOT_FOR_RECEIPT_INDEX = 'gate_dock_slot_receipt_open_uidx';

const PLAIN_TIME_PATTERN = '^([01][0-9]|2[0-3]):[0-5][0-9]$';
const isPlainTime = (column: PgColumn) => sql`${column} ~ ${sql.raw(`'${PLAIN_TIME_PATTERN}'`)}`;

const listOf = (codes: readonly string[]) => sql.raw(codes.map((code) => `'${code}'`).join(', '));

/** A weight is both null or both set, and a set value is above zero with a unit code. */
function weightChecks(name: string, value: PgColumn, unit: PgColumn) {
  const unitCodePattern = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;
  return [
    check(`gate_visit_${name}_pair_chk`, sql`(${value} is null) = (${unit} is null)`),
    check(`gate_visit_${name}_chk`, sql`${value} > 0`),
    check(`gate_visit_${name}_unit_chk`, sql`${unit} ~ ${sql.raw(`'${unitCodePattern}'`)}`),
  ];
}

/**
 * A vehicle that was not let in at once. It is held until somebody decides, or turned away the moment
 * it arrives. The row changes once, when a held vehicle is let in or turned away.
 */
export const gateStop = gate.table(
  'gate_stop',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    vehicleRef: text('vehicle_ref').notNull(),
    driverName: text('driver_name').notNull(),
    status: text('status').$type<GateStopStatus>().notNull(),
    /** A code of the pack's stop reasons (rule 8). */
    reasonCode: text('reason_code').notNull(),
    note: text('note'),
    /** Names kept as text so the screen shows them without a lookup. */
    stoppedById: uuid('stopped_by_id').notNull(),
    stoppedByName: text('stopped_by_name').notNull(),
    stoppedAt: timestamp('stopped_at', { withTimezone: true, mode: 'date' }).notNull(),
    decidedById: uuid('decided_by_id'),
    decidedByName: text('decided_by_name'),
    decidedAt: timestamp('decided_at', { withTimezone: true, mode: 'date' }),
    /** Why the vehicle was turned away. The stop keeps the reason it was held for. */
    decisionReasonCode: text('decision_reason_code'),
    decisionNote: text('decision_note'),
  },
  (table) => [
    unique('gate_stop_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    index('gate_stop_status_idx').on(
      table.tenantId,
      table.branchId,
      table.status,
      table.stoppedAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    check('gate_stop_status_chk', sql`${table.status} in (${listOf(gateStopStatuses)})`),
    check(
      'gate_stop_held_chk',
      sql`${table.status} <> 'held' or num_nonnulls(${table.decidedById}, ${table.decidedByName}, ${table.decidedAt}, ${table.decisionReasonCode}, ${table.decisionNote}) = 0`,
    ),
    check(
      'gate_stop_decided_chk',
      sql`${table.status} = 'held' or (${table.decidedById} is not null and ${table.decidedByName} is not null and ${table.decidedAt} is not null and ${table.decidedAt} >= ${table.stoppedAt})`,
    ),
    check(
      'gate_stop_turned_away_chk',
      sql`${table.status} <> 'turned_away' or ${table.decisionReasonCode} is not null`,
    ),
  ],
);

/**
 * An expected receipt the stopped vehicle brings. `open` is true until the stop is decided, and the
 * partial unique index lets one expected receipt have only one open stop.
 */
export const gateStopExpectedReceipt = gate.table(
  'gate_stop_expected_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateStopId: uuid('gate_stop_id').notNull(),
    /** Owner: purchasing.expected_receipt.id (ADR-0016). Checked through the host's port, not a foreign key. */
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    open: boolean('open').notNull().default(true),
  },
  (table) => [
    unique('gate_stop_expected_receipt_uk').on(
      table.tenantId,
      table.gateStopId,
      table.expectedReceiptId,
    ),
    uniqueIndex(OPEN_STOP_FOR_RECEIPT_INDEX)
      .on(table.tenantId, table.expectedReceiptId)
      .where(sql`${table.open}`),
    index('gate_stop_expected_receipt_receipt_idx').on(table.tenantId, table.expectedReceiptId),
    foreignKey({
      name: 'gate_stop_expected_receipt_stop_fk',
      columns: [table.tenantId, table.branchId, table.gateStopId],
      foreignColumns: [gateStop.tenantId, gateStop.branchId, gateStop.id],
    }).onDelete('restrict'),
  ],
);

/** One photo of a stop. The file itself is attached to the stop through `platform/files`. */
export const gateStopPhoto = gate.table(
  'gate_stop_photo',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateStopId: uuid('gate_stop_id').notNull(),
    /** Owner: files.attachment.id. A checked id, not a foreign key. */
    attachmentId: uuid('attachment_id').notNull(),
  },
  (table) => [
    unique('gate_stop_photo_uk').on(table.tenantId, table.gateStopId, table.attachmentId),
    foreignKey({
      name: 'gate_stop_photo_stop_fk',
      columns: [table.tenantId, table.branchId, table.gateStopId],
      foreignColumns: [gateStop.tenantId, gateStop.branchId, gateStop.id],
    }).onDelete('restrict'),
  ],
);

/**
 * One vehicle's stay at the gate. A lifecycle record: the row is inserted at gate-in and changes
 * once, at gate-out (GATE-T03), when `gate_out_at` is set. Vehicle, driver, gate-in and the
 * details the guard records at gate-in never change.
 */
export const gateVisit = gate.table(
  'gate_visit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    vehicleRef: text('vehicle_ref').notNull(),
    driverName: text('driver_name').notNull(),
    gateInAt: timestamp('gate_in_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Null while the vehicle is on site. */
    gateOutAt: timestamp('gate_out_at', { withTimezone: true, mode: 'date' }),
    /** Names kept as text so the screen shows them without a lookup. */
    recordedById: uuid('recorded_by_id').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
    /** The details below are all optional: visits recorded before them have none. */
    driverPhone: text('driver_phone'),
    containerRef: text('container_ref'),
    sealRef: text('seal_ref'),
    invoiceRef: text('invoice_ref'),
    deliveryNoteRef: text('delivery_note_ref'),
    /** The weighbridge reading at gate-in, and the gross weight the invoice states. */
    grossWeightValue: quantityColumn('gross_weight_value'),
    grossWeightUnit: text('gross_weight_unit'),
    invoiceGrossWeightValue: quantityColumn('invoice_gross_weight_value'),
    invoiceGrossWeightUnit: text('invoice_gross_weight_unit'),
    /** The stop this vehicle was let in from. Null for a vehicle that was let in at once. */
    gateStopId: uuid('gate_stop_id'),
  },
  (table) => [
    unique('gate_visit_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    // Visits that left stay in the table for good, so the on-site list needs an index without them.
    index('gate_visit_on_site_idx')
      .on(
        table.tenantId,
        table.branchId,
        table.gateInAt.desc().nullsFirst(),
        table.id.desc().nullsFirst(),
      )
      .where(sql`${table.gateOutAt} is null`),
    uniqueIndex(VISIT_OF_STOP_INDEX)
      .on(table.tenantId, table.gateStopId)
      .where(sql`${table.gateStopId} is not null`),
    foreignKey({
      name: 'gate_visit_gate_stop_fk',
      columns: [table.tenantId, table.branchId, table.gateStopId],
      foreignColumns: [gateStop.tenantId, gateStop.branchId, gateStop.id],
    }).onDelete('restrict'),
    check(
      'gate_visit_gate_out_chk',
      sql`${table.gateOutAt} is null or ${table.gateOutAt} >= ${table.gateInAt}`,
    ),
    ...weightChecks('gross_weight', table.grossWeightValue, table.grossWeightUnit),
    ...weightChecks(
      'invoice_gross_weight',
      table.invoiceGrossWeightValue,
      table.invoiceGrossWeightUnit,
    ),
  ],
);

/**
 * An expected receipt a visit brings. `on_site` is true until the visit's gate-out, and the partial
 * unique index lets one expected receipt be on only one visit that has not left.
 */
export const gateVisitExpectedReceipt = gate.table(
  'gate_visit_expected_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    /** Owner: purchasing.expected_receipt.id (ADR-0016). Checked through the host's port, not a foreign key. */
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    onSite: boolean('on_site').notNull().default(true),
  },
  (table) => [
    unique('gate_visit_expected_receipt_uk').on(
      table.tenantId,
      table.gateVisitId,
      table.expectedReceiptId,
    ),
    uniqueIndex(EXPECTED_RECEIPT_ON_SITE_INDEX)
      .on(table.tenantId, table.expectedReceiptId)
      .where(sql`${table.onSite}`),
    index('gate_visit_expected_receipt_receipt_idx').on(table.tenantId, table.expectedReceiptId),
    foreignKey({
      name: 'gate_visit_expected_receipt_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);

/** One security check the guard answered at gate-in. Written once with the visit, never updated. */
export const gateVisitCheck = gate.table(
  'gate_visit_check',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    checkKey: text('check_key').notNull(),
    passed: boolean('passed').notNull(),
  },
  (table) => [
    unique('gate_visit_check_uk').on(table.tenantId, table.gateVisitId, table.checkKey),
    check('gate_visit_check_key_chk', sql`${table.checkKey} in (${listOf(gateCheckKeys)})`),
    foreignKey({
      name: 'gate_visit_check_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);

/** One photo of a visit. The file itself is attached to the visit through `platform/files`. */
export const gateVisitPhoto = gate.table(
  'gate_visit_photo',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    /** Owner: files.attachment.id. A checked id, not a foreign key. */
    attachmentId: uuid('attachment_id').notNull(),
  },
  (table) => [
    unique('gate_visit_photo_uk').on(table.tenantId, table.gateVisitId, table.attachmentId),
    foreignKey({
      name: 'gate_visit_photo_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);

/** A dock door: master data of the branch. It is switched off, never deleted, and keeps its code. */
export const gateDockDoor = gate.table(
  'gate_dock_door',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    status: text('status').$type<DockDoorStatus>().notNull(),
  },
  (table) => [
    unique('gate_dock_door_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex(DOCK_DOOR_CODE_INDEX).on(table.tenantId, table.branchId, sql`lower(${table.code})`),
    check('gate_dock_door_status_chk', sql`${table.status} in (${listOf(dockDoorStatuses)})`),
  ],
);

/**
 * A door given to a visit. A change of door adds a row, and the visit row is not touched. `on_door`
 * is true until the vehicle moves to another door or leaves, and the partial unique indexes let a
 * door have one vehicle and a visit have one door at a time.
 */
export const gateVisitDoor = gate.table(
  'gate_visit_door',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    dockDoorId: uuid('dock_door_id').notNull(),
    /** Names kept as text so the screen shows them without a lookup. */
    assignedById: uuid('assigned_by_id').notNull(),
    assignedByName: text('assigned_by_name').notNull(),
    assignedAt: timestamp('assigned_at', { withTimezone: true, mode: 'date' }).notNull(),
    onDoor: boolean('on_door').notNull().default(true),
  },
  (table) => [
    uniqueIndex(DOOR_ONE_VEHICLE_INDEX)
      .on(table.tenantId, table.dockDoorId)
      .where(sql`${table.onDoor}`),
    uniqueIndex('gate_visit_door_current_uidx')
      .on(table.tenantId, table.gateVisitId)
      .where(sql`${table.onDoor}`),
    index('gate_visit_door_visit_idx').on(table.tenantId, table.gateVisitId),
    foreignKey({
      name: 'gate_visit_door_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'gate_visit_door_door_fk',
      columns: [table.tenantId, table.branchId, table.dockDoorId],
      foreignColumns: [gateDockDoor.tenantId, gateDockDoor.branchId, gateDockDoor.id],
    }).onDelete('restrict'),
  ],
);

/**
 * A booked slot: the plan for the delivery one vehicle brings, a door and a window. The date and the
 * two times are the branch's own, and no instant is derived from them (rule 4). It changes in place
 * while it is booked. No constraint refuses an overlap: every command that writes a slot holds the
 * door's lock and checks it.
 */
export const gateDockSlot = gate.table(
  'gate_dock_slot',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    dockDoorId: uuid('dock_door_id').notNull(),
    slotDate: date('slot_date', { mode: 'string' }).notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    status: text('status').$type<DockSlotStatus>().notNull(),
    /** Names kept as text so the screen shows them without a lookup. */
    bookedById: uuid('booked_by_id').notNull(),
    bookedByName: text('booked_by_name').notNull(),
    /** The visit that brought the slot's delivery. Set once, with the status `arrived`. */
    arrivedVisitId: uuid('arrived_visit_id'),
  },
  (table) => [
    unique('gate_dock_slot_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    index('gate_dock_slot_schedule_idx').on(
      table.tenantId,
      table.branchId,
      table.slotDate,
      table.dockDoorId,
    ),
    check('gate_dock_slot_status_chk', sql`${table.status} in (${listOf(dockSlotStatuses)})`),
    check('gate_dock_slot_start_chk', isPlainTime(table.startTime)),
    check('gate_dock_slot_end_chk', isPlainTime(table.endTime)),
    check('gate_dock_slot_window_chk', sql`${table.endTime} > ${table.startTime}`),
    check(
      'gate_dock_slot_arrived_chk',
      sql`(${table.status} = 'arrived') = (${table.arrivedVisitId} is not null)`,
    ),
    foreignKey({
      name: 'gate_dock_slot_door_fk',
      columns: [table.tenantId, table.branchId, table.dockDoorId],
      foreignColumns: [gateDockDoor.tenantId, gateDockDoor.branchId, gateDockDoor.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'gate_dock_slot_visit_fk',
      columns: [table.tenantId, table.branchId, table.arrivedVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);

/**
 * An expected receipt a slot is booked for. `open` is true while the slot is booked for it, and the
 * partial unique index lets one expected receipt have only one open slot.
 */
export const gateDockSlotExpectedReceipt = gate.table(
  'gate_dock_slot_expected_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateDockSlotId: uuid('gate_dock_slot_id').notNull(),
    /** Owner: purchasing.expected_receipt.id (ADR-0016). Checked through the host's port, not a foreign key. */
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    open: boolean('open').notNull().default(true),
  },
  (table) => [
    unique('gate_dock_slot_expected_receipt_uk').on(
      table.tenantId,
      table.gateDockSlotId,
      table.expectedReceiptId,
    ),
    uniqueIndex(OPEN_SLOT_FOR_RECEIPT_INDEX)
      .on(table.tenantId, table.expectedReceiptId)
      .where(sql`${table.open}`),
    foreignKey({
      name: 'gate_dock_slot_expected_receipt_slot_fk',
      columns: [table.tenantId, table.branchId, table.gateDockSlotId],
      foreignColumns: [gateDockSlot.tenantId, gateDockSlot.branchId, gateDockSlot.id],
    }).onDelete('restrict'),
  ],
);
