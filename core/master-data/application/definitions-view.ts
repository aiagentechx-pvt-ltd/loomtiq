import { permissionKey } from '@loomtiq/auth';
import type { ItemDefinitions } from '@loomtiq/contracts';
import { itemView } from '../domain/permissions';
import { assertCorporate, assertGranted, type MasterDataCaller } from './deps';

const VIEW = permissionKey(itemView);

/** The pack's classes and attributes with their English words, as the host loaded them. */
export function readItemDefinitions(
  caller: Pick<MasterDataCaller, 'auth' | 'granted'>,
  view: ItemDefinitions,
): ItemDefinitions {
  assertCorporate(caller.auth, VIEW);
  assertGranted(caller.granted, VIEW);
  return view;
}
