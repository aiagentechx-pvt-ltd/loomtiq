import { useState } from 'react';
import { AccessDenied, useBranchClock } from '@loomtiq/ui/shell';
import { FinishedGoodsScreen, httpInventoryCommandApi } from '@loomtiq/inventory/ui';
import { placeFinder } from './place-finder';
import { useSession } from '../../session/session';
import { findItems } from '../item-finder';
import { allows } from '../registry';

const PACKAGE_TYPE_KEY = 'carton';
const GROUP_TYPE_KEY = 'pallet';
const findStoragePlaces = placeFinder('storage');

function Receipt() {
  const [api] = useState(() => httpInventoryCommandApi());
  const { timeZone } = useBranchClock();
  return (
    <FinishedGoodsScreen
      api={api}
      timeZone={timeZone}
      packageTypeKey={PACKAGE_TYPE_KEY}
      groupTypeKey={GROUP_TYPE_KEY}
      findItems={findItems}
      findPlaces={findStoragePlaces}
      // The screen shows its own done message and offers the next receipt.
      onPosted={() => undefined}
    />
  );
}

/** Route chunk. The finished-goods receipt loads with this page, not with the shell entry. */
export default function FinishedGoodsPage() {
  const menu = useSession().menu;
  if (!menu || !allows(menu, 'inventory.production.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <Receipt />;
}
