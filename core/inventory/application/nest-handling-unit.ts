import { permissionKey } from '@loomtiq/auth';
import {
  handlingUnitErrors,
  nestHandlingUnitCommandSchema,
  nestHandlingUnitResultSchema,
  type NestHandlingUnitCommand,
  type NestHandlingUnitResult,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { CommandDefinition } from '@loomtiq/write';
import { handlingUnitSave } from '../domain/permissions';
import {
  findHandlingUnits,
  setHandlingUnitParent,
  type HandlingUnitNode,
} from '../infra/handling-unit-repository';
import { assertBranchInScope } from './create-stock';
import {
  lockAndReadUnitContents,
  refuseChangedTrees,
  refuseNestAtAnotherPlace,
  refuseNestIntoFullTree,
  type UnitTrees,
} from './handling-unit-contents';
import { refuse, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const UNIT_NOT_FOUND = 'The handling unit was not found.';
const PARENT_NOT_FOUND = 'The parent handling unit was not found.';
const PARENT_TYPE_UNKNOWN = 'The parent handling unit has a type the pack does not know.';
const ALREADY_THERE = 'The handling unit already sits there.';
const UNITS_CHANGED = 'The handling units changed while this waited. Try again.';

export interface NestHandlingUnitFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: InventoryPorts;
}

/** An unknown unit or parent, or one of another branch, is refused before any lock. */
async function refuseUnknownOrElsewhere(
  tx: AppDatabase,
  input: NestHandlingUnitCommand,
  branchId: string,
): Promise<void> {
  const { handlingUnitId, parentHandlingUnitId } = input;
  const found = await findHandlingUnits(tx, [
    handlingUnitId,
    ...(parentHandlingUnitId === null ? [] : [parentHandlingUnitId]),
  ]);
  const unit = found.get(handlingUnitId);
  if (unit === undefined) {
    return refuse('handlingUnitId', UNIT_NOT_FOUND, handlingUnitId);
  }
  if (unit.branchId !== branchId) {
    refuseWith(handlingUnitErrors.notHere, 'handlingUnitId', handlingUnitId);
  }
  if (parentHandlingUnitId === null) {
    return;
  }
  const parent = found.get(parentHandlingUnitId);
  if (parent === undefined) {
    return refuse('parentHandlingUnitId', PARENT_NOT_FOUND, parentHandlingUnitId);
  }
  if (parent.branchId !== branchId) {
    refuseWith(handlingUnitErrors.notHere, 'parentHandlingUnitId', parentHandlingUnitId);
  }
}

function refuseTypeNotAllowed(
  ports: InventoryPorts,
  unit: HandlingUnitNode,
  parent: HandlingUnitNode,
): void {
  const parentType = ports
    .trackingDefinitions()
    .handlingUnitTypes.find((type) => type.key === parent.typeKey);
  if (parentType === undefined) {
    refuse('parentHandlingUnitId', PARENT_TYPE_UNKNOWN, parent.typeKey);
  }
  if (!parentType.mayContain.includes(unit.typeKey)) {
    refuseWith(handlingUnitErrors.nestingNotAllowed, 'parentHandlingUnitId', parent.typeKey);
  }
}

function lockedUnit(trees: UnitTrees, handlingUnitId: string): HandlingUnitNode {
  const unit = trees.units.get(handlingUnitId);
  if (unit === undefined) {
    throw new Error(`Handling unit ${handlingUnitId} was not read with its tree.`);
  }
  return unit;
}

/** Each refusal at the field of the unit or parent it is about, in the order the issue lists them. */
function refuseNestProblems(
  trees: UnitTrees,
  ports: InventoryPorts,
  nest: { readonly unit: HandlingUnitNode; readonly parent: HandlingUnitNode | null },
): void {
  const { unit, parent } = nest;
  if (unit.parentHandlingUnitId === (parent?.id ?? null)) {
    refuse('parentHandlingUnitId', ALREADY_THERE, unit.code);
  }
  if (parent === null) {
    return;
  }
  refuseTypeNotAllowed(ports, unit, parent);
  const placed = { handlingUnitId: unit.id, parentHandlingUnitId: parent.id };
  refuseNestAtAnotherPlace(trees, placed);
  refuseNestIntoFullTree(trees, placed);
}

/**
 * Puts a handling unit in another, or takes it out with a null parent. Not a movement: the
 * stock stays where it is (ADR-0028 D6). The unit and the parent are read and checked for the
 * branch before any lock, then one lock covers both trees.
 */
export function nestHandlingUnitCommand(
  factory: NestHandlingUnitFactoryInput,
): CommandDefinition<NestHandlingUnitCommand, NestHandlingUnitResult> {
  return {
    module: 'inventory',
    name: 'nest_handling_unit',
    permission: { kind: 'catalogue', key: permissionKey(handlingUnitSave) },
    schema: nestHandlingUnitCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: nestHandlingUnitResultSchema,
    handle: async ({ input, tx, stamp, scope }) => {
      assertBranchInScope(scope, factory.branchId);
      const { handlingUnitId, parentHandlingUnitId } = input;
      await refuseUnknownOrElsewhere(tx, input, factory.branchId);
      const trees = await lockAndReadUnitContents(
        tx,
        parentHandlingUnitId === null ? [handlingUnitId] : [handlingUnitId, parentHandlingUnitId],
      );
      await refuseChangedTrees(tx, trees, { field: 'handlingUnitId', message: UNITS_CHANGED });
      const unit = lockedUnit(trees, handlingUnitId);
      const parent = parentHandlingUnitId === null ? null : lockedUnit(trees, parentHandlingUnitId);
      refuseNestProblems(trees, factory.ports, { unit, parent });
      await setHandlingUnitParent(tx, stamp, {
        handlingUnitIds: [handlingUnitId],
        parentHandlingUnitId,
      });
      return {
        result: { commandId: input.commandId, handlingUnitId, parentHandlingUnitId },
        auditedRows: [
          {
            entity: 'handling_unit',
            entityId: handlingUnitId,
            action: 'update',
            branchId: factory.branchId,
            fields: [
              {
                field: 'parent_handling_unit_id',
                before: unit.parentHandlingUnitId,
                after: parentHandlingUnitId,
              },
            ],
          },
        ],
      };
    },
  };
}
