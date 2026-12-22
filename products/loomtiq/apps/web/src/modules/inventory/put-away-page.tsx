import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpHandlingUnitApi,
  httpInventoryCommandApi,
  httpInventoryReadApi,
  httpPlaceRuleApi,
  PutAwayScreen,
} from '@loomtiq/inventory/ui';
import { placeFinder } from './place-finder';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const findStoragePlaces = placeFinder('storage');

function PutAwayWithPlaces({ canSave }: { canSave: boolean }) {
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const [unitCommands] = useState(() => httpHandlingUnitApi());
  const [placeRules] = useState(() => httpPlaceRuleApi());
  return (
    <PutAwayScreen
      api={api}
      commands={commands}
      unitCommands={unitCommands}
      placeRules={placeRules}
      findPlaces={findStoragePlaces}
      canSave={canSave}
    />
  );
}

/** Route chunk. The put-away screen loads with this page, not with the shell entry. */
export default function PutAwayPage() {
  const menu = useSession().menu;
  if (!menu || !allowsScreen(menu, 'inventory.put-away.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <PutAwayWithPlaces canSave={allows(menu, 'inventory.put-away.save')} />;
}
