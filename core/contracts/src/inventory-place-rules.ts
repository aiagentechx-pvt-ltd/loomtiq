import { z } from 'zod';
import { code, commandId } from './inventory-commands';
import { count } from './purchasing-refs';

export const placeRulePaths = {
  rules: '/v1/inventory/place-rules',
  suggestions: '/v1/inventory/put-away-suggestions',
} as const;

export const placeRuleLimits = {
  capacityUnitsMax: 9999,
  rulesPerBranchMax: 2000,
  suggestionUnitsMax: 50,
  withoutMax: 10,
} as const;

export const placeRuleErrors = {
  zoneMismatch: {
    code: 'place_zone_mismatch',
    message: 'The zone of this place does not take stock in this status.',
  },
  zoneUnknown: { code: 'place_zone_unknown', message: 'The pack has no such zone.' },
  notAPlace: {
    code: 'place_rule_not_for_place',
    message: 'Only an active physical place of this branch takes a rule.',
  },
} as const;

/** A zone refuses the wrong stock; capacity only steers (ADR-0034 D3, D4). Null clears a setting. */
export const savePlaceRuleCommandSchema = z.object({
  commandId,
  locationId: z.uuid(),
  expectedVersion: z.number().int().min(1).nullable(),
  zoneKey: code.nullable(),
  capacityUnits: z.number().int().min(1).max(placeRuleLimits.capacityUnitsMax).nullable(),
});

/** `id1,id2` in a query string, or a repeated parameter that arrives as an array. */
function idsFromQuery(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export const putAwaySuggestionQuerySchema = z.object({
  handlingUnitIds: z.preprocess(
    idsFromQuery,
    z.array(z.uuid()).min(1).max(placeRuleLimits.suggestionUnitsMax),
  ),
  /** Places to skip, for a storekeeper who turned a suggestion down. */
  without: z.preprocess(
    idsFromQuery,
    z.array(z.uuid()).max(placeRuleLimits.withoutMax).default([]),
  ),
});

export const putAwaySuggestionReasonKeys = ['zone_matches_status', 'has_room', 'no_limit'] as const;
export const putAwayNoPlaceReasons = [
  'no_zone_takes_status',
  'every_place_full',
  'nothing_free',
] as const;

export const putAwaySuggestionSchema = z.object({
  handlingUnitId: z.uuid(),
  place: z
    .object({
      id: z.uuid(),
      code: z.string(),
      path: z.string(),
      zoneKey: code.nullable(),
      used: count,
      capacityUnits: z.number().int().nullable(),
      reasonKeys: z.array(z.enum(putAwaySuggestionReasonKeys)),
    })
    .nullable(),
  noPlace: z.enum(putAwayNoPlaceReasons).nullable(),
});

export type SavePlaceRuleCommand = z.infer<typeof savePlaceRuleCommandSchema>;
export type PutAwaySuggestionQuery = z.infer<typeof putAwaySuggestionQuerySchema>;
export type PutAwaySuggestion = z.infer<typeof putAwaySuggestionSchema>;
