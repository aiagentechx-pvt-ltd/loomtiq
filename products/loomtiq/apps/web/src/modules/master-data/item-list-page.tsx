import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpItemApi, ItemList, ItemListActions } from '@loomtiq/master-data/ui';
import { ErrorState } from '@loomtiq/ui/form';
import { AccessDenied, useMessages } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';
import { allows } from '../registry';
import { useUnitCatalogue } from '../unit-lookup';

/** Route chunk. The item list loads with this page, not with the shell entry. */
export default function ItemListPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const t = useMessages();
  const [api] = useState(() => httpItemApi());
  const { state, retry } = useUnitCatalogue();

  if (!allows(menu, 'master-data.item.view')) {
    return <AccessDenied code="AUTH-005" />;
  }

  const canSave = allows(menu, 'master-data.item.save');
  const createItem = () => void navigate('/master-data/items/new');
  return (
    <>
      <PageActions>
        <ItemListActions
          canSave={canSave}
          onCreate={createItem}
          onImport={() => void navigate('/master-data/items/import')}
        />
      </PageActions>
      {state.kind === 'failed' ? (
        <ErrorState
          titleKey="list.error.load"
          titleVars={{ Entity: t('item.field.baseUnit') }}
          onRetry={retry}
        />
      ) : null}
      <ItemList
        api={api}
        // Without the units the list still reads; its unit column shows a dash.
        units={state.kind === 'ready' ? state.rows : []}
        canSave={canSave}
        canEdit={allows(menu, 'master-data.item.edit')}
        onCreate={createItem}
        onOpen={(itemId) => void navigate(`/master-data/items/${itemId}`)}
      />
    </>
  );
}
