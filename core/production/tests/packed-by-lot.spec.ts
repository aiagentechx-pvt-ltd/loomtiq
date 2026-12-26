import { packedByLot, type PostedMovement } from '../domain';

const bulkItem = { itemId: 'item_bulk', variantId: null };
const small = { itemId: 'item_small', variantId: null };
const large = { itemId: 'item_large', variantId: null };
const other = { itemId: 'item_other', variantId: null };

const consumed = (item: typeof small, value: string, lotId: string | null = 'lot_a') => ({
  ...item,
  lotId,
  stockKeyId: 'key_a',
  effect: 'consumed' as const,
  quantity: { value, unit: 'KGM' },
});
const produced = (item: typeof small, value: string) => ({
  ...item,
  lotId: 'lot_of_pieces',
  stockKeyId: 'key_b',
  effect: 'produced' as const,
  quantity: { value, unit: 'H87' },
});
const movement = (
  movementId: string,
  lines: PostedMovement['lines'],
  reversalOf: string | null = null,
): PostedMovement => ({ movementId, movementType: 'production', reversalOf, lines });

const packedOf = (movements: readonly PostedMovement[]) =>
  packedByLot(movements, bulkItem, [small, large]);

describe('what was packed of each bulk lot', () => {
  it('#1512 TC4 adds up the bulk and the pieces of one lot over all movements', () => {
    const lots = packedOf([
      movement('1', [consumed(bulkItem, '10'), consumed(other, '20'), produced(small, '20')]),
      movement('2', [consumed(bulkItem, '5.5'), produced(small, '4'), produced(small, '6')]),
      movement('3', [consumed(bulkItem, '4'), produced(large, '1')]),
    ]);
    expect(lots).toEqual([
      {
        lotId: 'lot_a',
        consumed: { value: '19.5', unit: 'KGM' },
        pieces: [
          { output: small, count: '30' },
          { output: large, count: '1' },
        ],
      },
    ]);
  });

  it('#1512 TC4 keeps each lot apart, and bulk without a lot', () => {
    const lots = packedOf([
      movement('1', [consumed(bulkItem, '10'), produced(small, '20')]),
      movement('2', [consumed(bulkItem, '8', 'lot_b'), produced(small, '16')]),
      movement('3', [consumed(bulkItem, '6', null), produced(small, '12')]),
    ]);
    expect(lots.map(({ lotId, consumed: { value } }) => [lotId, value])).toEqual([
      ['lot_a', '10'],
      ['lot_b', '8'],
      [null, '6'],
    ]);
  });

  it('#1512 TC4 leaves out a movement that was reversed, and one that filled no pieces', () => {
    const packing = [consumed(bulkItem, '10'), produced(small, '20')];
    const lots = packedOf([
      movement('1', packing),
      movement('2', packing, '1'),
      movement('3', [consumed(bulkItem, '3')]),
      movement('4', [produced(bulkItem, '500')]),
    ]);
    expect(lots).toEqual([]);
  });
});
