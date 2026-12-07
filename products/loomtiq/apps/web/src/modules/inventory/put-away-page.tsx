import { useEffect, useState } from 'react';
import { ErrorState, LoadingState, type SelectOption } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpInventoryCommandApi,
  httpInventoryReadApi,
  listLocations,
  PutAwayScreen,
} from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

type StorageLocations =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; options: readonly SelectOption<string>[] };

function useStorageLocations(): StorageLocations {
  const [state, setState] = useState<StorageLocations>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    listLocations(fetch, { type: 'storage' }).then(
      (list) => {
        if (!cancelled) {
          setState({
            kind: 'ready',
            options: list.rows.map((row) => ({ value: row.id, label: row.code })),
          });
        }
      },
      () => {
        if (!cancelled) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}

function PutAwayWithLocations({ canSave }: { canSave: boolean }) {
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const locations = useStorageLocations();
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
