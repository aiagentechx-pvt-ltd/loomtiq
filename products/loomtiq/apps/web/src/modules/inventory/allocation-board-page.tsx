import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import { AllocationBoard, httpMaterialRequestApi } from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. The allocation board loads with this page, not with the shell entry. */
export default function AllocationBoardPage() {
  const menu = useSession().menu;
  const [api] = useState(() => httpMaterialRequestApi());
  if (!menu || !allowsScreen(menu, 'inventory.material-request.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <AllocationBoard
      api={api}
      issueHref={(materialRequestId) => `/inventory/issue/${encodeURIComponent(materialRequestId)}`}
      canAllocate={allows(menu, 'inventory.allocation.save')}
      canRelease={allows(menu, 'inventory.allocation.cancel')}
    />
  );
}
