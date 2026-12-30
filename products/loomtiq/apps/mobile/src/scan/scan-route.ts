import type { ScanReference, ScanResult } from '@loomtiq/contracts';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import type { AppRoute } from '../navigation/routes';

/** One thing a scan matched: the code to show and the route that opens it. */
export interface ScanMatch {
  code: string;
  route: AppRoute;
}

/** What a scan asks the screen to do: open one thing, say nothing matched, say why it opens nothing, or let the person pick. */
export type ScanOutcome =
  | { kind: 'open'; route: AppRoute }
  | { kind: 'none' }
  | { kind: 'refused'; messageKey: MessageKey; values?: MessageValues }
  | { kind: 'pick'; matches: readonly ScanMatch[] };

function matchOf(reference: ScanReference): ScanMatch {
  switch (reference.kind) {
    case 'handling_unit':
      return {
        code: reference.code,
        route: {
          name: 'lookup',
          handlingUnitId: reference.handlingUnitId,
          code: reference.code,
        },
      };
    case 'lot':
      return {
        code: reference.code,
        route: {
          name: 'lookup',
          lotId: reference.lotId,
          code: reference.code,
          item: reference.item,
        },
      };
    case 'variant':
      return {
        code: reference.gtin,
        route: {
          name: 'lookup',
          variantId: reference.variantId,
          code: reference.gtin,
          item: reference.item,
        },
      };
    case 'location':
      return {
        code: reference.path,
        route: { name: 'lookup', locationId: reference.locationId, code: reference.path },
      };
  }
}

/** One match opens its lookup, none is a refusal, and several are listed for the person to pick (Q7). */
export function routeForScan(result: ScanResult): ScanOutcome {
  const matches = result.references.map(matchOf);
  const [first, second] = matches;
  if (first === undefined) {
    return { kind: 'none' };
  }
  if (second === undefined) {
    return { kind: 'open', route: first.route };
  }
  return { kind: 'pick', matches };
}
