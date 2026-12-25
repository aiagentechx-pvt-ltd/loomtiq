import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { httpItemApi, ItemForm, VariantsPanel } from '@loomtiq/master-data/ui';
import { ErrorState, LoadingState } from '@loomtiq/ui/form';
import { AccessDenied, useMessages } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import { useUnitCatalogue } from '../unit-lookup';
import { useItemLeaving } from './use-item-leaving';

/** Route chunk. The item form and its variants load with this page, not with the shell entry. */
export default function ItemPage() {
  const { menu } = useSession();
  const t = useMessages();
  const navigate = useNavigate();
  const leaf = useParams()['*'] ?? '';
  const [api] = useState(() => httpItemApi());
  const { state, retry } = useUnitCatalogue();
  const leaving = useItemLeaving();
  const [savedVersion, setSavedVersion] = useState<number | null>(null);

  if (!allows(menu, 'master-data.item.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return (
      <ErrorState
        titleKey="list.error.load"
        titleVars={{ Entity: t('item.field.baseUnit') }}
        onRetry={retry}
      />
    );
  }

  const itemId = leaf === 'new' ? null : leaf;
  const rights = {
    canSave: allows(menu, 'master-data.item.save'),
    canEdit: allows(menu, 'master-data.item.edit'),
  };
  return (
    <>
      <ItemForm
        api={api}
        itemId={itemId}
        units={state.rows}
        {...rights}
        {...leaving.form}
        onSaved={({ id, version }) => {
          setSavedVersion(version);
          void navigate(`/master-data/items/${id}`, { replace: itemId === null });
        }}
        onCancel={() => void navigate('/master-data/items')}
      />
      {itemId === null ? null : (
        // The class of the item decides what a variant needs, so a saved item reads them again.
        <VariantsPanel
          key={`${itemId}:${String(savedVersion)}:${String(leaving.variantKey)}`}
          api={api}
          itemId={itemId}
          {...rights}
          {...leaving.variant}
        />
      )}
    </>
  );
}
