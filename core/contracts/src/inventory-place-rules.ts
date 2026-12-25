import { z } from 'zod';
import { code, commandId } from './inventory-commands';
import { pageSize, pageToken } from './inventory-read';
import { count } from './purchasing-refs';

export const placeRulePaths = {
  rules: '/v1/inventory/place-rules',
  zones: '/v1/inventory/place-zones',
  withoutZone: '/v1/inventory/places-without-zone',
  suggestions: '/v1/inventory/put-away-suggestions',
  nearlyFull: '/v1/inventory/nearly-full-places',
} as const;

export const placeRuleLimits = {
  capacityUnitsMax: 9999,
  rulesPerBranchMax: 2000,
  suggestionUnitsMax: 50,
  withoutMax: 10,
  nearlyFullPlacesMax: 10,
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

/** The percent of its capacity from which a place counts as nearly full. The pack sets it. */
export const nearlyFullPercentSchema = z.number().int().min(1).max(100);

/** A place whose units reach the pack's percent of its capacity. */
export const nearlyFullPlaceSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  path: z.string(),
  /** Outermost handling units plus loose stock lines, as a put-away suggestion counts them. */
  used: count,
  capacityUnits: z.number().int().min(1),
});

/** The nearly full places of the caller's branches. `nearlyFullPercent` is null, and no place is listed, when the pack sets none. */
export const nearlyFullPlacesSchema = z.object({
  nearlyFullPercent: nearlyFullPercentSchema.nullable(),
  /** How many places are nearly full, also those left out of `places`. */
  placeCount: count,
  /** The places with the most of their capacity in use, the fullest first. */
  places: z.array(nearlyFullPlaceSchema).max(placeRuleLimits.nearlyFullPlacesMax),
});

/** One place rule as a person reads it: the place, its zone and capacity, and the version to send back as `expectedVersion`. */
export const placeRuleViewSchema = z.object({
  locationId: z.uuid(),
  code: z.string(),
  name: z.string(),
  path: z.string(),
  zoneKey: code.nullable(),
  capacityUnits: z.number().int().nullable(),
  version: z.number().int().min(1),
});

/** The rules of the caller's branches, by place path. */
export const placeRuleListSchema = z.object({ rows: z.array(placeRuleViewSchema) });

export const placesWithoutZoneQuerySchema = z.object({
  pageSize,
  pageToken: pageToken.optional(),
});

/** A place no zone applies to. Its version is null when it has no rule of its own; its capacity is the one that applies, which may come from a place above. */
export const placeWithoutZoneSchema = placeRuleViewSchema.extend({
  zoneKey: z.null(),
  version: placeRuleViewSchema.shape.version.nullable(),
});

/** One page of the places of the caller's branches that no zone applies to, by place path. */
export const placesWithoutZoneSchema = z.object({
  rows: z.array(placeWithoutZoneSchema),
  nextPageToken: z.string().nullable(),
});

/** A zone the pack lists: its key, its name in the caller's language and the statuses it takes. */
export const placeZoneViewSchema = z.object({
  key: code,
  label: z.string().min(1),
  statuses: z.array(z.string().min(1)),
});

/** The zones a place rule may name; empty when the edition lists none. */
export const placeZoneListSchema = z.object({ zones: z.array(placeZoneViewSchema) });

export type PlaceZoneList = z.infer<typeof placeZoneListSchema>;
export type PlaceZoneView = z.infer<typeof placeZoneViewSchema>;
export type PlaceRuleView = z.infer<typeof placeRuleViewSchema>;
export type PlaceRuleList = z.infer<typeof placeRuleListSchema>;
export type PlacesWithoutZoneQuery = z.input<typeof placesWithoutZoneQuerySchema>;
export type PlaceWithoutZone = z.infer<typeof placeWithoutZoneSchema>;
export type PlacesWithoutZone = z.infer<typeof placesWithoutZoneSchema>;
export type SavePlaceRuleCommand = z.infer<typeof savePlaceRuleCommandSchema>;
export type PutAwaySuggestionQuery = z.infer<typeof putAwaySuggestionQuerySchema>;
export type PutAwaySuggestion = z.infer<typeof putAwaySuggestionSchema>;
export type NearlyFullPlace = z.infer<typeof nearlyFullPlaceSchema>;
export type NearlyFullPlaces = z.infer<typeof nearlyFullPlacesSchema>;
