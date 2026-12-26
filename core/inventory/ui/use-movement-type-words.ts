import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

/** The words of each core movement type, by its key. */
export const movementTypeWordKeys: ReadonlyMap<string, MessageKey> = new Map([
  ['receipt', 'inventory.movementType.receipt'],
  ['put_away', 'inventory.movementType.putAway'],
  ['transfer', 'inventory.movementType.transfer'],
  ['adjustment', 'inventory.movementType.adjustment'],
  ['status_change', 'inventory.movementType.statusChange'],
  ['issue_production', 'inventory.movementType.issueProduction'],
  ['return_production', 'inventory.movementType.returnProduction'],
  ['issue_general', 'inventory.movementType.issueGeneral'],
  ['ship', 'inventory.movementType.ship'],
  ['scrap', 'inventory.movementType.scrap'],
  ['opening_balance', 'inventory.movementType.openingBalance'],
  ['production', 'inventory.movementType.production'],
  ['reversal', 'inventory.movementType.reversal'],
  ['pack', 'inventory.movementType.pack'],
  ['unpack', 'inventory.movementType.unpack'],
]);

/** The words of a movement type; a type this screen does not know yet shows as its key. */
export function useMovementTypeWords(): (movementType: string) => string {
  const t = useMessages();
  return (movementType) => {
    const wordKey = movementTypeWordKeys.get(movementType);
    return wordKey === undefined ? movementType : t(wordKey);
  };
}
