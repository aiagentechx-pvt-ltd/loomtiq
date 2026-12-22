import { placeRuleListSchema, type PlaceRuleList } from '@loomtiq/contracts';
import { findPlaceRulesWithPlaces } from '../infra/place-rule-repository';
import { readInScope, type InventoryReader } from './read-deps';

/** The zone and capacity rules of the caller's branches, one row per place with a rule, by path. */
export function readPlaceRules(reader: InventoryReader): Promise<PlaceRuleList> {
  return readInScope(reader, async (tx) =>
    placeRuleListSchema.parse({ rows: await findPlaceRulesWithPlaces(tx) }),
  );
}
