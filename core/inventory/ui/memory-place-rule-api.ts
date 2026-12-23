import {
  placeRuleListSchema,
  placesWithoutZoneSchema,
  placeZoneListSchema,
  type PlaceRuleList,
  type PlaceRuleView,
  type PlacesWithoutZone,
  type PlaceZoneList,
  type PutAwaySuggestion,
  type SavePlaceRuleCommand,
} from '@loomtiq/contracts';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { PlaceRuleApi, SavedPlaceRule } from './http-place-rule-api';
import {
  placeRuleSamplePlacesWithoutRule,
  placeRuleSamplePlaceWithoutZone,
  placeRuleSampleRows,
  placeRuleSampleZones,
} from './place-rule-sample';

/** The write API's code for a save made on an old version. */
const STALE_VERSION_CODE = 'WRITE-003';
const STALE_VERSION_MESSAGE = 'Your save was not applied.';
const NOT_FOUND_CODE = 'WRITE-002';
const FIRST_VERSION = 1;

/**
 * In-memory place rules that refuse a save on an old version as the server does, and store the
 * first rule of a sample place that has none. Suggestions are not part of the setup screen, so
 * there are none.
 */
export class MemoryPlaceRuleApi implements PlaceRuleApi {
  private rules: PlaceRuleList['rows'];

  constructor(rows: readonly PlaceRuleView[] = placeRuleSampleRows) {
    this.rules = structuredClone([...rows]);
  }

  list(): Promise<PlaceRuleList> {
    return Promise.resolve(placeRuleListSchema.parse({ rows: structuredClone(this.rules) }));
  }

  zones(): Promise<PlaceZoneList> {
    return Promise.resolve(
      placeZoneListSchema.parse({
        zones: placeRuleSampleZones.map((zone) => ({
          key: zone.value,
          label: zone.label,
          statuses: ['available'],
        })),
      }),
    );
  }

  /** Every place on one page: the rules with no zone, and the sample place no rule covers until it has one. */
  withoutZone(): Promise<PlacesWithoutZone> {
    const { locationId } = placeRuleSamplePlaceWithoutZone;
    const hasOwnRule = this.rules.some((rule) => rule.locationId === locationId);
    return Promise.resolve(
      placesWithoutZoneSchema.parse({
        rows: [
          ...this.rules.filter((rule) => rule.zoneKey === null),
          ...(hasOwnRule ? [] : [placeRuleSamplePlaceWithoutZone]),
        ],
        nextPageToken: null,
      }),
    );
  }

  save(command: SavePlaceRuleCommand): Promise<SavedPlaceRule> {
    const stored = this.rules.find((rule) => rule.locationId === command.locationId);
    if (stored === undefined) {
      return this.saveFirstRule(command);
    }
    if (stored.version !== command.expectedVersion) {
      return Promise.reject(
        new InventoryCommandFailure({
          code: STALE_VERSION_CODE,
          message: STALE_VERSION_MESSAGE,
        }),
      );
    }
    const version = stored.version + 1;
    this.rules = this.rules.map((rule) =>
      rule === stored
        ? {
            ...rule,
            zoneKey: command.zoneKey,
            capacityUnits: command.capacityUnits,
            version,
          }
        : rule,
    );
    return Promise.resolve({
      commandId: command.commandId,
      locationId: command.locationId,
      version,
    });
  }

  private saveFirstRule(command: SavePlaceRuleCommand): Promise<SavedPlaceRule> {
    const place = placeRuleSamplePlacesWithoutRule.find(
      (candidate) => candidate.locationId === command.locationId,
    );
    if (place === undefined || command.expectedVersion !== null) {
      return Promise.reject(
        new InventoryCommandFailure({ code: NOT_FOUND_CODE, message: 'The record was not found.' }),
      );
    }
    const { commandId, locationId, zoneKey, capacityUnits } = command;
    this.rules = [...this.rules, { ...place, zoneKey, capacityUnits, version: FIRST_VERSION }];
    return Promise.resolve({ commandId, locationId, version: FIRST_VERSION });
  }

  suggest(): Promise<PutAwaySuggestion[]> {
    return Promise.resolve([]);
  }
}
