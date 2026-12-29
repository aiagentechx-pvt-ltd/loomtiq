import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  httpHandlingUnitApi,
  httpInventoryCommandApi,
  httpInventoryReadApi,
  MovementList,
  type MovementListFilter,
} from '@loomtiq/inventory/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { z } from 'zod';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { placePathFinder } from './place-finder';
import { useDispatchMoveWarning } from './use-dispatch-move-warning';

const findPlacesToMoveTo = placePathFinder('storage,staging,receiving,quality');
/** The server takes no return into receiving. */
const findPlacesToReturnTo = placePathFinder('storage,staging,quality');
const plainDateSchema = z.iso.date();

function filterIn(params: URLSearchParams): MovementListFilter {
  const movementType = params.get('movementType') ?? undefined;
  // A date the calendar does not have is left out: the server would refuse the list.
  const businessDate = plainDateSchema.safeParse(params.get('date')).data;
  return {
    ...(movementType === undefined || movementType === '' ? {} : { movementType }),
    ...(businessDate === undefined ? {} : { from: businessDate, to: businessDate }),
  };
}

function paramsOf(filter: MovementListFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.movementType !== undefined) params.set('movementType', filter.movementType);
  if (filter.from !== undefined) params.set('date', filter.from);
  return params;
}

/** Route chunk. The movements list loads with this page, not with the shell entry. */
export default function MovementsPage() {
  const menu = useSession().menu;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const [unitCommands] = useState(() => httpHandlingUnitApi());
  const moveWarning = useDispatchMoveWarning(menu);
  if (!menu || !allowsScreen(menu, 'inventory.ledger.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <MovementList
      api={api}
      movementHref={(movementId) => `/inventory/movement/${encodeURIComponent(movementId)}`}
      initialFilter={filterIn(params)}
      actions={{
        commands,
        unitCommands,
        findPlaces: findPlacesToMoveTo,
        findReturnPlaces: findPlacesToReturnTo,
        moveWarning,
        canTransfer: allows(menu, 'inventory.transfer.save'),
        canReturn: allows(menu, 'inventory.return-production.save'),
        onOpenCounts: () => {
          void navigate('/inventory/counts');
        },
        onFilterChange: (filter) => setParams(paramsOf(filter), { replace: true }),
      }}
    />
  );
}
