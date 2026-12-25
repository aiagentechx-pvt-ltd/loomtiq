import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpItemApi, ItemImport } from '@loomtiq/master-data/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';

/** Route chunk. The import loads with this page, not with the shell entry. */
export default function ItemImportPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpItemApi());
  return (
    <ItemImport
      api={api}
      canSave={allows(menu, 'master-data.item.save')}
      onOpenList={() => void navigate('/master-data/items')}
    />
  );
}
