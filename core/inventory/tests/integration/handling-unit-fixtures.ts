import { and, eq } from 'drizzle-orm';
import { inventoryCommandLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type TestDatabase } from '@loomtiq/testing';
import {
  receiveStockCommand,
  setTrackingDimensionsCommand,
  type PlaceStockFactoryInput,
} from '../../index';
import { handlingUnitTypesPackSchema } from '../../domain';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { branchId, clerk, ports, runCommand, seedItem } from './inventory-fixtures';

/** The business date of every posting in the handling-unit specs (move, nest, pack). */
export const DAY = '2026-12-17';

/** A pallet holds boxes and cartons but no stock directly; a box holds 5 keys, a carton `linesMax`. */
export const unitPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_pallet',
          messageKey: 'pack.pallet',
          maxContentKeys: 0,
          mayContain: ['type_box', 'type_carton'],
        },
        { key: 'type_box', messageKey: 'pack.box', maxContentKeys: 5 },
        {
          key: 'type_carton',
          messageKey: 'pack.carton',
          maxContentKeys: inventoryCommandLimits.linesMax,
        },
      ],
    }).types,
  }),
};

export type Parent = { code: string; typeKey: string } | null;

export const pallet = (code: string): Parent => ({ code, typeKey: 'type_pallet' });
export const nar = (value: string) => ({ value, unit: 'NAR' });

export function factoryAt(branch: 0 | 1 = 0): PlaceStockFactoryInput {
  return { branchId: branchId(branch), ports: unitPorts };
}

/** An item kept in handling units, maybe also by lot. */
export async function unitItem(lotTracked = false) {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked, expiryRequired: false, handlingUnitTracked: true };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

export function receiveAt(branch: 0 | 1, lines: unknown[]) {
  return runCommand(receiveStockCommand(factoryAt(branch)), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: null,
    lines,
  });
}

/** What a refused command must match: its field, and its code or message when the row names one. */
export function refusalMatcher(refused: {
  readonly field: string;
  readonly refusal: string | undefined;
  readonly message?: string;
}) {
  const { field, refusal, message } = refused;
  return {
    ...(refusal === undefined ? {} : { refusalCode: refusal }),
    fields: [
      { field, ...(message === undefined ? {} : { message: expect.stringContaining(message) }) },
    ],
  };
}

/** Reads of stored units and their audited parent changes, as the clerk. */
export function unitReads(database: TestDatabase) {
  return {
    storedUnit: async (code: string) => {
      const [row] = await asUser(database, clerk(), (tx) =>
        tx.select().from(handlingUnit).where(eq(handlingUnit.code, code)),
      );
      if (row === undefined) {
        throw new Error(`No handling unit ${code} is stored.`);
      }
      return row;
    },
    parentUpdatesOf: (handlingUnitId: string) =>
      asUser(database, clerk(), (tx) =>
        tx
          .select({ before: auditEntryProbe.beforeValue, after: auditEntryProbe.afterValue })
          .from(auditEntryProbe)
          .where(
            and(
              eq(auditEntryProbe.entity, 'handling_unit'),
              eq(auditEntryProbe.entityId, handlingUnitId),
              eq(auditEntryProbe.action, 'update'),
              eq(auditEntryProbe.fieldName, 'parent_handling_unit_id'),
            ),
          ),
      ),
  };
}
