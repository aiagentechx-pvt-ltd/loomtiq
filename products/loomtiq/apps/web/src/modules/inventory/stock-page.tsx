import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { httpLabellingApi } from '@loomtiq/labelling/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpHandlingUnitApi,
  httpInventoryCommandApi,
  httpInventoryReadApi,
  StockExplorer,
} from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { stockLabelPrintAction } from '../labelling/label-print-action';
import { readReprintReasons } from '../labelling/reprint-reasons-api';
import { allows, allowsScreen } from '../registry';
import { placePathFinder } from './place-finder';

/** A transfer takes production too, but stock goes there by an issue. */
const findPlacesToMoveTo = placePathFinder('storage,staging,receiving,quality');

/** Route chunk. The stock explorer loads with this page, not with the shell entry. */
export default function StockPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const [unitCommands] = useState(() => httpHandlingUnitApi());
  const [labelling] = useState(() => httpLabellingApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const stateKey = params.get('state');
  return (
    <StockExplorer
      api={api}
      initialStateKey={stateKey || undefined}
      move={
        allows(menu, 'inventory.transfer.save')
          ? { commands, unitCommands, findPlaces: findPlacesToMoveTo }
          : undefined
      }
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
