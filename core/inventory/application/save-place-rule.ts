import { z } from 'zod';
import { permissionKey } from '@loomtiq/auth';
import {
  placeRuleErrors,
  placeRuleLimits,
  savePlaceRuleCommandSchema,
  type SavePlaceRuleCommand,
} from '@loomtiq/contracts';
import {
  WriteError,
  WriteErrorCode,
  writeErrorMessage,
  type AuditedRow,
  type CommandDefinition,
  type CommandSession,
} from '@loomtiq/write';
import { physicalLocationTypes } from '../domain/location-type';
import { placeRuleSave } from '../domain/permissions';
import { findLocation } from '../infra/location-repository';
import {
  countPlaceRules,
  findPlaceRule,
  insertPlaceRule,
  updatePlaceRule,
  type PlaceRuleRecord,
} from '../infra/place-rule-repository';
import { refuse, refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const savePlaceRuleResultSchema = z.object({
  commandId: z.uuid(),
  locationId: z.uuid(),
  version: z.number().int().min(1),
});

export type SavePlaceRuleResult = z.infer<typeof savePlaceRuleResultSchema>;

type Session = CommandSession<SavePlaceRuleCommand>;

const PLACE_RULE_LIMIT_MESSAGE = `A branch holds at most ${placeRuleLimits.rulesPerBranchMax} place rules.`;

export interface SavePlaceRuleFactoryInput {
  /** The principal's active branch, never a body field. */
  readonly branchId: string;
  readonly ports: Pick<InventoryPorts, 'placeZones'>;
}

function versionConflict(current: PlaceRuleRecord): WriteError {
  return new WriteError(WriteErrorCode.conflict, writeErrorMessage(WriteErrorCode.conflict), {
    conflict: {
      version: current.version,
      changedBy: { type: 'user', displayName: current.updatedBy },
      changedAt: current.updatedAt.toISOString(),
      server: null,
    },
  });
}

function zoneKeysOf(ports: SavePlaceRuleFactoryInput['ports']): ReadonlySet<string> {
  return new Set(ports.placeZones?.().zones.map((zone) => zone.key));
}

interface AuditedChange {
  readonly action: 'insert' | 'update';
  readonly ruleId: string;
  readonly branchId: string;
  /** The rule as stored before the change; null for a first save. */
  readonly stored: PlaceRuleRecord | null;
  readonly input: SavePlaceRuleCommand;
}

function auditedRowOf({ action, ruleId, branchId, stored, input }: AuditedChange): AuditedRow {
  return {
    entity: 'place_rule',
    entityId: ruleId,
    action,
    branchId,
    fields: [
      { field: 'location_id', after: input.locationId },
      { field: 'zone_key', before: stored?.zoneKey ?? null, after: input.zoneKey },
      {
        field: 'capacity_units',
        before: stored?.capacityUnits ?? null,
        after: input.capacityUnits,
      },
    ],
  };
}

async function refuseUnlessPlaceOfBranch(
  session: Session,
  factory: SavePlaceRuleFactoryInput,
): Promise<void> {
  const place = await findLocation(session.tx, session.input.locationId);
  const isPlaceOfBranch =
    place !== null &&
    place.active &&
    place.branchId === factory.branchId &&
    physicalLocationTypes.some((type) => type === place.locationType);
  if (!isPlaceOfBranch) {
    refuseWith(placeRuleErrors.notAPlace, 'locationId', session.input.locationId);
  }
}

async function createRule(session: Session, factory: SavePlaceRuleFactoryInput) {
  const { input, tx, stamp } = session;
  const held = await countPlaceRules(tx, factory.branchId);
  if (held >= placeRuleLimits.rulesPerBranchMax) {
    refuse('locationId', PLACE_RULE_LIMIT_MESSAGE, String(held));
  }
  const ruleId = await insertPlaceRule(tx, stamp, {
    zoneKey: input.zoneKey,
    capacityUnits: input.capacityUnits,
    branchId: factory.branchId,
    locationId: input.locationId,
  });
  if (ruleId === null) {
    const winner = await findPlaceRule(tx, input.locationId);
    if (winner === null) {
      throw new Error(`Place rule for ${input.locationId} vanished after a conflicting insert.`);
    }
    throw versionConflict(winner);
  }
  return {
    result: { commandId: input.commandId, locationId: input.locationId, version: 1 },
    auditedRows: [
      auditedRowOf({
        action: 'insert',
        ruleId,
        branchId: factory.branchId,
        stored: null,
        input,
      }),
    ],
  };
}

async function changeRule(
  session: Session,
  factory: SavePlaceRuleFactoryInput,
  stored: PlaceRuleRecord,
) {
  const { input, tx, stamp } = session;
  const changed = await updatePlaceRule(tx, stamp, {
    zoneKey: input.zoneKey,
    capacityUnits: input.capacityUnits,
    id: stored.id,
    expectedVersion: stored.version,
  });
  if (!changed) {
    throw versionConflict(stored);
  }
  return {
    result: {
      commandId: input.commandId,
      locationId: input.locationId,
      version: stored.version + 1,
    },
    auditedRows: [
      auditedRowOf({
        action: 'update',
        ruleId: stored.id,
        branchId: factory.branchId,
        stored,
        input,
      }),
    ],
  };
}

async function savePlaceRule(session: Session, factory: SavePlaceRuleFactoryInput) {
  const { input, tx, scope } = session;
  if (!scope.branchIds.includes(factory.branchId)) {
    refuse('branch', 'The branch is outside your scope.', factory.branchId);
  }
  await refuseUnlessPlaceOfBranch(session, factory);
  if (input.zoneKey !== null && !zoneKeysOf(factory.ports).has(input.zoneKey)) {
    refuseWith(placeRuleErrors.zoneUnknown, 'zoneKey', input.zoneKey);
  }
  const stored = await findPlaceRule(tx, input.locationId);
  if (stored === null && input.expectedVersion !== null) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  if (stored === null) {
    return createRule(session, factory);
  }
  if (stored.version !== input.expectedVersion) {
    throw versionConflict(stored);
  }
  return changeRule(session, factory, stored);
}

/**
 * Saves the zone and capacity of one active physical place of the branch. A null setting clears it.
 * `expectedVersion` is null for a place with no rule yet, else the version the caller read.
 */
export function savePlaceRuleCommand(
  factory: SavePlaceRuleFactoryInput,
): CommandDefinition<SavePlaceRuleCommand, SavePlaceRuleResult> {
  return {
    module: 'inventory',
    name: 'save_place_rule',
    permission: { kind: 'catalogue', key: permissionKey(placeRuleSave) },
    schema: savePlaceRuleCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: savePlaceRuleResultSchema,
    handle: (session) => savePlaceRule(session, factory),
  };
}
