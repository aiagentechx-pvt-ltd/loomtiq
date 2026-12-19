import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpInventoryCommandApi,
  httpInventoryReadApi,
  listLocations,
  PutAwayScreen,
  type PlaceFinder,
} from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const findStoragePlaces: PlaceFinder = async (search, pageToken) => {
  const list = await listLocations(fetch, {
    type: 'storage',
    ...(search === undefined ? {} : { search }),
    ...(pageToken === undefined ? {} : { pageToken }),
  });
  return {
    rows: list.rows.map((row) => ({ value: row.id, label: row.code })),
    nextPageToken: list.nextPageToken,
  };
};

function PutAwayWithPlaces({ canSave }: { canSave: boolean }) {
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  return (
    <PutAwayScreen api={api} commands={commands} findPlaces={findStoragePlaces} canSave={canSave} />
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
