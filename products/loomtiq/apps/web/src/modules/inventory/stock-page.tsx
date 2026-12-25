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
import { findInspectionRequestId } from './stock-inspection';

const WORKLIST_PATH = '/quality/worklist';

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
  const [quality] = useState(() => httpQualityApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const stateKey = params.get('state');

  /** Opens the request that decides the line, or the worklist when it cannot be named or opened. */
  async function openInspection(line: StockLine, canOpenRequest: boolean) {
    const requestId = canOpenRequest
      ? await findInspectionRequestId({ stock: api, quality }, line).catch(() => undefined)
      : undefined;
    void navigate(requestId === undefined ? WORKLIST_PATH : `/quality/requests/${requestId}`);
  }

  return (
    <StockExplorer
      api={api}
      initialStateKey={stateKey || undefined}
      changes={{
        commands,
        unitCommands,
        findPlaces: findPlacesToMoveTo,
        canMove: allows(menu, 'inventory.transfer.save'),
        canChangeStatus: allows(menu, 'inventory.status-change.save'),
        onOpenInspection: allowsScreen(menu, 'quality.request.view')
          ? (line) => void openInspection(line, allowsScreen(menu, 'quality.disposition.save'))
          : undefined,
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
