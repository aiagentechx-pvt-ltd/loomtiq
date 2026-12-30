import type { ComponentType } from 'react';
import type { GatePassDirection, ScanReference } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { DispenseScreen } from '../dispense/dispense-screen';
import { HeldStopScreen } from '../gate/held-stop-screen';
import { PassCheckScreen } from '../gate/pass-check-screen';
import { PassListScreen } from '../gate/pass-list-screen';
import { Home } from '../home/home';
import type { SignedInPerson } from '../home/signed-in-person';
import { LookupScreen } from '../lookup/lookup-screen';
import { PackOutputScreen } from '../pack-output/pack-output-screen';
import { PutawayScreen } from '../putaway/putaway-screen';
import { DeliveryPicker } from '../receive/delivery-picker';
import { ReceiveScreen } from '../receive/receive-screen';
import type { AppSettings } from '../settings';
import type { BuiltRouteName } from './built-routes';
import type { RouteStack } from './use-route-stack';

/** The item a scanned lot or variant belongs to, kept with the route so the lookup can name it. */
type ScanItem = Extract<ScanReference, { kind: 'lot' }>['item'];

/** What was saved, in words that name the vehicle. */
export interface SavedAtGate {
  messageKey: MessageKey;
  vehicle: string;
}

/** Every place the app can show. Add a route here when its screen task starts. */
export type AppRoute =
  | { name: 'home' }
  | { name: 'lookup' }
  | { name: 'lookup'; handlingUnitId: string; code: string }
  | { name: 'lookup'; lotId: string; code: string; item: ScanItem }
  | { name: 'lookup'; variantId: string; code: string; item: ScanItem }
  | { name: 'lookup'; locationId: string; code: string }
  | { name: 'dispense' }
  /** `saved` is what the guard has just done with a vehicle; the list says it. */
  | { name: 'gatePasses'; saved?: SavedAtGate }
  /** `documentId` is the expected receipt of an inbound pass, the dispatch of an outbound one. */
  | { name: 'gatePass'; direction: GatePassDirection; number: string; documentId: string }
  /** A vehicle held at the gate. */
  | { name: 'heldStop'; gateStopId: string; vehicle: string }
  | { name: 'packOutput' }
  | { name: 'putaway' }
  | { name: 'receive' }
  | { name: 'receiving'; goodsReceiptId: string };

export interface ScreenProps extends Pick<RouteStack, 'push' | 'back' | 'backTo'> {
  route: AppRoute;
  person: SignedInPerson;
  /** The device's unit and gate, shown in the status strip and under the greeting. */
  device: Pick<AppSettings, 'deviceUnitCode' | 'deviceGateName'>;
  connection: Reachability;
  onSignOut: () => void;
}

/** The built screens. Each later screen task adds one line; a route that is not listed is not built. */
const builtScreens: Record<BuiltRouteName, ComponentType<ScreenProps>> = {
  dispense: DispenseScreen,
  gatePass: PassCheckScreen,
  gatePasses: PassListScreen,
  heldStop: HeldStopScreen,
  home: Home,
  lookup: LookupScreen,
  packOutput: PackOutputScreen,
  putaway: PutawayScreen,
  receive: DeliveryPicker,
  receiving: ReceiveScreen,
};

/** The screen that draws a route. A route nobody built draws home, so the person is never stuck. */
export function screenFor(route: AppRoute): ComponentType<ScreenProps> {
  return builtScreens[route.name] ?? Home;
}
