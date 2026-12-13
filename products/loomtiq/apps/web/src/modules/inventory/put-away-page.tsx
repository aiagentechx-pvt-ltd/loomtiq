import { useState } from 'react';
import { ErrorState, LoadingState } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpInventoryCommandApi,
  httpInventoryReadApi,
  PutAwayScreen,
} from '@loomtiq/inventory/ui';
import { useLocationOptions } from './use-location-options';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

function PutAwayWithLocations({ canSave }: { canSave: boolean }) {
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const locations = useLocationOptions('storage');
  if (locations.kind === 'loading') {
    return <LoadingState />;
  }
  if (locations.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  return (
    <PutAwayScreen
      api={api}
      commands={commands}
      storageLocations={locations.options}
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
  return <PutAwayWithLocations canSave={allows(menu, 'inventory.put-away.save')} />;
}
