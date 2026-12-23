import { useEffect, useState } from 'react';
import {
  httpInventoryReadApi,
  httpPlaceRuleApi,
  PlaceRulesScreen,
  type PlaceReads,
} from '@loomtiq/inventory/ui';
import { ErrorState, LoadingState, type SelectOption } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { placePathFinder } from './place-finder';

/** Where stock is stored or held, as a stock count offers them; put-away checks a zone there. */
const zonedPlaceTypes = 'storage,staging,quality';

const findPlacesToSet = placePathFinder(zonedPlaceTypes);

type ZonesLoad =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; zones: readonly SelectOption<string>[] };

function PlaceRulesWithZones({
  canSave,
  canFindPlaces,
}: {
  canSave: boolean;
  canFindPlaces: boolean;
}) {
  const [api] = useState(() => httpPlaceRuleApi());
  const [placeReads] = useState((): PlaceReads => {
    const reads = httpInventoryReadApi();
    return { findPlaces: findPlacesToSet, readRack: (locationId) => reads.placeRack(locationId) };
  });
  const [zones, setZones] = useState<ZonesLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.zones().then(
      (list) => {
        if (!cancelled) {
          setZones({
            kind: 'ready',
            zones: list.zones.map((zone) => ({ value: zone.key, label: zone.label })),
          });
        }
      },
      () => {
        if (!cancelled) {
          setZones({ kind: 'failed' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, attempt]);

  if (zones.kind === 'loading') {
    return <LoadingState />;
  }
  if (zones.kind === 'failed') {
    return (
      <ErrorState
        titleKey="inventory.placeRules.error.zones"
        onRetry={() => {
          setZones({ kind: 'loading' });
          setAttempt((previous) => previous + 1);
        }}
      />
    );
  }
  return (
    <PlaceRulesScreen
      api={api}
      canSave={canSave}
      zones={zones.zones}
      placeReads={canFindPlaces ? placeReads : undefined}
    />
  );
}

/** Route chunk. The setup screen loads with this page, not with the shell entry. */
export default function PlaceRulesPage() {
  const menu = useSession().menu;
  if (!menu || !allowsScreen(menu, 'inventory.place-rule.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <PlaceRulesWithZones
      canSave={allows(menu, 'inventory.place-rule.save')}
      canFindPlaces={allows(menu, 'inventory.stock.view')}
    />
  );
}
