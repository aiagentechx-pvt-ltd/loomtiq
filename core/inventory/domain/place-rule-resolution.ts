/** What a place rule row says about its place; a null setting means the rule leaves it open. */
export interface PlaceRuleSetting {
  readonly zoneKey: string | null;
  readonly capacityUnits: number | null;
}

const PATH_SEPARATOR = '/';

/**
 * The rule that applies to a place: its own row, else the row of the nearest ancestor, found by
 * path (ADR-0034 D2). Null means unrestricted. Rules are indexed by place path, loaded once (D6).
 */
export function resolvePlaceRule(
  placePath: string,
  rulesByPath: ReadonlyMap<string, PlaceRuleSetting>,
): PlaceRuleSetting | null {
  let path = placePath;
  while (path !== '') {
    const rule = rulesByPath.get(path);
    if (rule !== undefined) {
      return rule;
    }
    const lastSeparator = path.lastIndexOf(PATH_SEPARATOR);
    path = lastSeparator === -1 ? '' : path.slice(0, lastSeparator);
  }
  return null;
}
