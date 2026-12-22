import { useState } from 'react';
import { z } from 'zod';
import { requestableItemPageSchema, requestableItemPaths } from '@loomtiq/contracts';
import { AccessDenied, useBranchClock } from '@loomtiq/ui/shell';
import { FinishedGoodsScreen, httpInventoryCommandApi } from '@loomtiq/inventory/ui';
import { placeFinder } from './place-finder';
import { useSession } from '../../session/session';
import { allows } from '../registry';

const PACKAGE_TYPE_KEY = 'carton';
const GROUP_TYPE_KEY = 'pallet';
const envelopeSchema = z.object({ ['data']: requestableItemPageSchema });
const findStoragePlaces = placeFinder('storage');

async function findItems(search: string) {
  const query = new URLSearchParams({ search });
  const path = `${requestableItemPaths.items}?${query.toString()}`;
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`GET ${path} answered ${String(response.status)}`);
  }
  return envelopeSchema.parse(await response.json()).data.rows;
}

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
