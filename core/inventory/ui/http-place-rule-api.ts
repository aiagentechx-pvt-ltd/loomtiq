import {
  placeRuleListSchema,
  placeRulePaths,
  placesWithoutZoneSchema,
  placeZoneListSchema,
  putAwaySuggestionSchema,
  type PlaceRuleList,
  type PlacesWithoutZone,
  type PlacesWithoutZoneQuery,
  type PlaceZoneList,
  type PutAwaySuggestion,
  type PutAwaySuggestionQuery,
  type SavePlaceRuleCommand,
} from '@loomtiq/contracts';
import { z } from 'zod';
import { postCommand } from './http-inventory-command-api';
import { queryString, readData, send } from './http-inventory-read-api';

const savedRuleSchema = z.object({
  commandId: z.uuid(),
  locationId: z.uuid(),
  version: z.number().int().min(1),
});

export type SavedPlaceRule = z.infer<typeof savedRuleSchema>;

/** The place rules and the put-away suggestions, for the setup screen and the put-away screen. */
export interface PlaceRuleApi {
  /** The rules of the caller's branches, by place path. */
  list(): Promise<PlaceRuleList>;
  /** The zones the pack lists, with their words; empty when the edition has none. */
  zones(): Promise<PlaceZoneList>;
  /** One page of the places no zone applies to, by place path. */
  withoutZone(query: PlacesWithoutZoneQuery): Promise<PlacesWithoutZone>;
  /** Saves one place's zone and capacity; a refusal is an `InventoryCommandFailure`. */
  save(command: SavePlaceRuleCommand): Promise<SavedPlaceRule>;
  /** A place for each handling unit asked, read-only. */
  suggest(query: PutAwaySuggestionQuery): Promise<PutAwaySuggestion[]>;
}

/** Browser client for the place rule and suggestion routes. The shell proxies `/v1` to the api. */
export function httpPlaceRuleApi(fetchImpl: typeof fetch = fetch): PlaceRuleApi {
  return {
    async list() {
      const response = await send(fetchImpl, placeRulePaths.rules);
      if (!response.ok) {
        throw new Error('The place rules could not be loaded.');
      }
      return placeRuleListSchema.parse(await readData(response));
    },
    async zones() {
      const response = await send(fetchImpl, placeRulePaths.zones);
      if (!response.ok) {
        throw new Error('The place zones could not be loaded.');
      }
      return placeZoneListSchema.parse(await readData(response));
    },
    async withoutZone(query) {
      const response = await send(fetchImpl, `${placeRulePaths.withoutZone}?${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The places with no zone could not be loaded.');
      }
      return placesWithoutZoneSchema.parse(await readData(response));
    },
    save: (command) =>
      postCommand({
        fetchImpl,
        path: placeRulePaths.rules,
        command,
        parse: (value) => savedRuleSchema.parse(value),
      }),
    async suggest(query) {
      const response = await send(fetchImpl, `${placeRulePaths.suggestions}?${queryString(query)}`);
      if (!response.ok) {
        throw new Error('The put-away suggestions could not be loaded.');
      }
      return z.array(putAwaySuggestionSchema).parse(await readData(response));
    },
  };
}
