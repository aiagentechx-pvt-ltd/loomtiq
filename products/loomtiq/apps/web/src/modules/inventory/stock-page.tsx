import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { StockLine } from '@loomtiq/contracts';
import { httpLabellingApi } from '@loomtiq/labelling/ui';
import { AccessDenied, useMessages } from '@loomtiq/ui/shell';
import {
  httpHandlingUnitApi,
  httpInventoryCommandApi,
  httpInventoryReadApi,
  StockExplorer,
  type SavedStockView,
  type SavedStockViewsSetup,
} from '@loomtiq/inventory/ui';
import { httpQualityApi } from '@loomtiq/quality/ui';
import { httpShippingApi, type ShippingApi } from '@loomtiq/shipping/ui';
import { savedStockViewsOf } from '../../session/preferences';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { usePreference } from '../../shell/home-preferences';
import { stockLabelPrintAction } from '../labelling/label-print-action';
import { readReprintReasons } from '../labelling/reprint-reasons-api';
import { allows, allowsScreen } from '../registry';
import { placePathFinder } from './place-finder';
import { useOpenInspection } from './use-open-inspection';

/** A transfer takes production too, but stock goes there by an issue. */
const findPlacesToMoveTo = placePathFinder('storage,staging,receiving,quality');

/** A dispatch read still open after this long is treated as a failed check. */
const DISPATCH_READ_WAIT_MS = 5000;

/** The place in the address. Without its path the filter shows the id until stock there names it. */
function locationIn(params: URLSearchParams) {
  const id = params.get('locationId');
  return id === null ? undefined : { id, name: params.get('locationPath') ?? id };
}

/** The person's saved views, read the same way the host reads quick access. */
function useStockSavedViews(menu: MenuResponse | null): SavedStockViewsSetup {
  const userKey = menu === null ? null : `${menu.user.tenantId}:${menu.user.id}`;
  const preference = usePreference(userKey, 'savedViews');
  const views = savedStockViewsOf(preference.value);
  return {
    views,
    save: async (view: SavedStockView) => {
      const kept = views.filter((saved) => saved.name.toLowerCase() !== view.name.toLowerCase());
      await preference.save([...kept, view]);
    },
  };
}

/**
 * The warning for a move of this stock. Several ready dispatches are named newest first.
 * A failed read still lets the person move, and asks for no second confirmation.
 */
async function warningBeforeMove(
  shipping: ShippingApi,
  t: ReturnType<typeof useMessages>,
  stockKeyId: string,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const dispatches = await Promise.race([
      shipping.readyDispatchesOfStock(stockKeyId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The dispatch read did not settle.')),
          DISPATCH_READ_WAIT_MS,
        );
      }),
    ]);
    if (dispatches.length === 0) return undefined;
    if (dispatches.length === 1) {
      const number = dispatches[0]?.number ?? '';
      return { text: t('inventory.stock.move.onDispatch', { number }), confirmAgain: true };
    }
    const numbers = dispatches.map((dispatch) => dispatch.number).join(', ');
    return { text: t('inventory.stock.move.onDispatches', { numbers }), confirmAgain: true };
  } catch {
    return { text: t('inventory.stock.move.couldNotCheck'), confirmAgain: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Route chunk. The stock explorer loads with this page, not with the shell entry. */
export default function StockPage() {
  const session = useSession();
  const navigate = useNavigate();
  const t = useMessages();
  const [params] = useSearchParams();
  const [api] = useState(() => httpInventoryReadApi());
  const [commands] = useState(() => httpInventoryCommandApi());
  const [unitCommands] = useState(() => httpHandlingUnitApi());
  const [labelling] = useState(() => httpLabellingApi());
  const [quality] = useState(() => httpQualityApi());
  const [shipping] = useState(() => httpShippingApi());
  const { openWorklist, openRequestOf } = useOpenInspection({ stock: api, quality });
  const menu = session.menu;
  const savedViews = useStockSavedViews(menu);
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
        moveWarning: allowsScreen(menu, 'shipping.dispatch.view')
          ? (stockKeyId) => warningBeforeMove(shipping, t, stockKeyId)
          : undefined,
        canMove: allows(menu, 'inventory.transfer.save'),
        canChangeStatus: allows(menu, 'inventory.status-change.save'),
        onOpenInspection: allowsScreen(menu, 'quality.request.view') ? openInspection : undefined,
      }}
      savedViews={savedViews}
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
