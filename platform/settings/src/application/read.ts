import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import type { SettingRow } from '../../infra/repository';
import { listRows } from '../../infra/repository';
import type { AttributeDefinition, GroupDefinition } from '../domain/group';
import {
  appliesOn,
  everApplied,
  lockAbove,
  resolveAttribute,
  type Origin,
  type ValueRow,
} from '../domain/resolve';
import {
  assertInAssignment,
  chainFor,
  inAssignment,
  todayFor,
  type Chain,
  type SettingsDeps,
} from './hierarchy';
import { toRecord, type SettingRecord } from './record';

export interface ReadCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
}

export interface ReadInput {
  readonly group: string;
  readonly unitId: string | null;
  readonly subject?: string | undefined;
  readonly asOf?: string | undefined;
}

export type ResolvedOrigin =
  { kind: 'default' } | (Extract<Origin, { kind: 'set' }> & { unitName: string | null });

export interface EffectiveAttribute {
  readonly key: string;
  readonly value: unknown;
  readonly origin: ResolvedOrigin;
  readonly lockedAt: string | null;
  readonly own: SettingRecord | null;
  /** The last value of this scope that starts after `asOf`. A new value cannot start before it. */
  readonly planned: SettingRecord | null;
}

export interface EffectiveValues {
  readonly group: string;
  readonly subject: string | null;
  readonly level: string;
  readonly unitId: string;
  readonly asOf: string;
  readonly attributes: readonly EffectiveAttribute[];
}

export interface LevelValue {
  readonly level: string;
  readonly unitId: string;
  readonly unitName: string | null;
  readonly allowed: boolean;
  readonly canEdit: boolean;
  readonly lockedAbove: boolean;
  readonly record: SettingRecord | null;
  readonly shadowed: boolean;
}

export interface AttributeValues {
  readonly group: string;
  readonly attribute: string;
  readonly subject: string | null;
  readonly asOf: string;
  readonly effective: { value: unknown; origin: ResolvedOrigin; lockedAt: string | null };
  readonly levels: readonly LevelValue[];
}

/** Subject rules shared by reads and writes: a group with a subject needs one, others take none. */
export function subjectKeyOf(group: GroupDefinition, subject: string | undefined): string {
  const given = subject?.trim() ?? '';
  if (group.subject ? given === '' : subject !== undefined && given !== '') {
    throw new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
      fields: [
        {
          field: 'subject',
          message: group.subject ? 'Choose a subject.' : 'This group has no subject.',
        },
      ],
    });
  }
  return given;
}

export function requireGroup(deps: SettingsDeps, key: string): GroupDefinition {
  const group = deps.registry.find(key);
  if (!group) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return group;
}

export function requireAttribute(group: GroupDefinition, key: string): AttributeDefinition {
  const attribute = Object.hasOwn(group.attributes, key) ? group.attributes[key] : undefined;
  if (!attribute) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  return attribute;
}

function valueRow(row: SettingRow): ValueRow {
  return {
    id: row.id,
    scopeUnitId: row.scopeUnitId,
    scopeLevel: row.scopeLevel,
    value: row.value,
    locked: row.locked,
    validFrom: row.validFrom,
    validTo: row.validTo,
    version: row.version,
  };
}

function withName(origin: Origin, chain: Chain): ResolvedOrigin {
  if (origin.kind === 'default') {
    return origin;
  }
  const link = chain.find((item) => item.unitId === origin.unitId);
  return { ...origin, unitName: link?.name ?? null };
}

/** The value stored at exactly the target scope that applies on `asOf`, or null. */
function ownRecord(rows: readonly SettingRow[], attribute: string, target: string, asOf: string) {
  const own = rows
    .filter((row) => row.attributeKey === attribute && row.scopeUnitId === target)
    .filter((row) => appliesOn(row, asOf))
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  return own ? toRecord(own) : null;
}

/** The last value planned at exactly the target scope to start after `asOf`, or null. */
function plannedRecord(rows: readonly SettingRow[], target: string, asOf: string) {
  const planned = rows
    .filter((row) => row.scopeUnitId === target && row.validFrom > asOf && everApplied(row))
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  return planned ? toRecord(planned) : null;
}

async function load(caller: ReadCaller, deps: SettingsDeps, input: ReadInput, tx: AppDatabase) {
  const group = requireGroup(deps, input.group);
  const subjectKey = subjectKeyOf(group, input.subject);
  const today = await todayFor(tx, deps, input.unitId, new Date());
  const asOf = input.asOf ?? today;
  const chain = await chainFor(tx, deps, caller.auth.tenantId, input.unitId, asOf);
  assertInAssignment(caller.auth, chain);
  const rows = await listRows(
    tx,
    group.key,
    subjectKey,
    chain.map((link) => link.unitId),
  );
  return { group, subjectKey, asOf, chain, rows };
}

/** Every attribute of a group, resolved for one scope, with where each value came from. */
export function readEffective(
  caller: ReadCaller,
  deps: SettingsDeps,
  input: ReadInput,
): Promise<EffectiveValues> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { group, subjectKey, asOf, chain, rows } = await load(caller, deps, input, tx);
    const target = chain[chain.length - 1];
    if (!target) {
      throw new Error('The chain is never empty.');
    }
    return {
      group: group.key,
      subject: group.subject ? subjectKey : null,
      level: target.level,
      unitId: target.unitId,
      asOf,
      attributes: Object.entries(group.attributes).map(([key, attribute]) => {
        const mine = rows.filter((row) => row.attributeKey === key);
        const resolved = resolveAttribute(attribute, chain, mine.map(valueRow), asOf);
        return {
          key,
          value: resolved.value,
          origin: withName(resolved.origin, chain),
          lockedAt: resolved.lockedAt,
          own: ownRecord(mine, key, target.unitId, asOf),
          planned: plannedRecord(mine, target.unitId, asOf),
        };
      }),
    };
  });
}

export interface ResolveInput {
  readonly tenantId: string;
  readonly group: string;
  readonly unitId: string;
  readonly subject?: string | undefined;
  readonly at: Date;
}

/**
 * A group's values as they apply to a unit on its business date, by attribute, inside the caller's
 * transaction. For a command that acts by a setting: it does not check that the user may read the
 * levels above their own unit, so never return the result as an answer about settings.
 */
export async function resolveSettings(
  tx: AppDatabase,
  deps: SettingsDeps,
  input: ResolveInput,
): Promise<Readonly<Record<string, unknown>>> {
  const group = requireGroup(deps, input.group);
  const subjectKey = subjectKeyOf(group, input.subject);
  const asOf = await todayFor(tx, deps, input.unitId, input.at);
  const chain = await chainFor(tx, deps, input.tenantId, input.unitId, asOf);
  const scopeUnitIds = chain.map((link) => link.unitId);
  const rows = await listRows(tx, group.key, subjectKey, scopeUnitIds);
  return Object.fromEntries(
    Object.entries(group.attributes).map(([key, attribute]) => {
      const mine = rows.filter((row) => row.attributeKey === key).map(valueRow);
      return [key, resolveAttribute(attribute, chain, mine, asOf).value];
    }),
  );
}

/** One attribute at every level from the tenant down to the scope: where the value comes from. */
export function readAttributeValues(
  caller: ReadCaller,
  deps: SettingsDeps,
  input: ReadInput & { readonly attribute: string },
): Promise<AttributeValues> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const { group, subjectKey, asOf, chain, rows } = await load(caller, deps, input, tx);
    const attribute = requireAttribute(group, input.attribute);
    const mine = rows.filter((row) => row.attributeKey === input.attribute);
    const values = mine.map(valueRow);
    const resolved = resolveAttribute(attribute, chain, values, asOf);
    const levels = chain.map((link, index): LevelValue => {
      const above = chain.slice(0, index + 1);
      const lockedAbove = lockAbove(above, values, asOf) !== null;
      const allowed = attribute.levels.includes(link.level);
      const record = ownRecord(mine, input.attribute, link.unitId, asOf);
      return {
        level: link.level,
        unitId: link.unitId,
        unitName: link.name,
        allowed,
        canEdit: allowed && inAssignment(caller.auth, above) && !lockedAbove,
        lockedAbove,
        record,
        shadowed:
          record !== null &&
          (lockedAbove ||
            (resolved.origin.kind === 'set' && resolved.origin.recordId !== record.id)),
      };
    });
    return {
      group: group.key,
      attribute: input.attribute,
      subject: group.subject ? subjectKey : null,
      asOf,
      effective: {
        value: resolved.value,
        origin: withName(resolved.origin, chain),
        lockedAt: resolved.lockedAt,
      },
      levels,
    };
  });
}
