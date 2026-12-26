import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { StockLine } from '@loomtiq/contracts';
import { httpLabellingApi } from '@loomtiq/labelling/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpHandlingUnitApi,
  httpInventoryCommandApi,
  httpInventoryReadApi,
  StockExplorer,
} from '@loomtiq/inventory/ui';
import { httpQualityApi } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { stockLabelPrintAction } from '../labelling/label-print-action';
import { readReprintReasons } from '../labelling/reprint-reasons-api';
import { allows, allowsScreen } from '../registry';
import { placePathFinder } from './place-finder';
import { useOpenInspection } from './use-open-inspection';

/** A transfer takes production too, but stock goes there by an issue. */
const findPlacesToMoveTo = placePathFinder('storage,staging,receiving,quality');

/** The place in the address. Without its path the filter shows the id until stock there names it. */
function locationIn(params: URLSearchParams) {
  const id = params.get('locationId');
  return id === null ? undefined : { id, name: params.get('locationPath') ?? id };
}

/** Route chunk. The stock explorer loads with this page, not with the shell entry. */
export default function StockPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const [unitCommands] = useState(() => httpHandlingUnitApi());
  const [labelling] = useState(() => httpLabellingApi());
  const [quality] = useState(() => httpQualityApi());
  const { openWorklist, openRequestOf } = useOpenInspection({ stock: api, quality });
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const openInspection = allowsScreen(menu, 'quality.disposition.save')
    ? (line: StockLine) => void openRequestOf(line)
    : openWorklist;
  return (
    <StockExplorer
      api={api}
      initialStateKey={params.get('state') ?? undefined}
      initialSearch={params.get('search') ?? undefined}
      initialLocation={locationIn(params)}
      changes={{
        commands,
        unitCommands,
        findPlaces: findPlacesToMoveTo,
        canMove: allows(menu, 'inventory.transfer.save'),
        canChangeStatus: allows(menu, 'inventory.status-change.save'),
        onOpenInspection: allowsScreen(menu, 'quality.request.view') ? openInspection : undefined,
      }}
      printAction={stockLabelPrintAction(menu, {
        api: labelling,
        readReasons: readReprintReasons,
      })}
      onOpenAllocation={
        allowsScreen(menu, 'inventory.material-request.view')
          ? () => {
              void navigate('/inventory/allocation');
            }
          : undefined
      }
    />
  );
}
