import { useState } from 'react';
import { ErrorState, LoadingState } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpMaterialRequestApi, RaiseMaterialRequestScreen } from '@loomtiq/inventory/ui';
import { useLocationOptions } from './use-location-options';
import { useSession } from '../../session/session';
import { allows } from '../registry';

function RaiseWithPlaces() {
  const [api] = useState(() => httpMaterialRequestApi());
  const places = useLocationOptions('production');
  if (places.kind === 'loading') {
    return <LoadingState />;
  }
  if (places.kind === 'failed') {
    return <ErrorState titleKey="inventory.error.load" />;
  }
  return <RaiseMaterialRequestScreen api={api} productionPlaces={places.options} />;
}

/** Route chunk. The raise screen loads with this page, not with the shell entry. */
export default function RaiseMaterialRequestPage() {
  const menu = useSession().menu;
  if (!menu || !allows(menu, 'inventory.material-request.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <RaiseWithPlaces />;
}
