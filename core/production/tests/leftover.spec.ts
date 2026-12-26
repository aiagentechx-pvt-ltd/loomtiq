import { leftoverOf, type PostedMovement } from '../domain';

const lot = { itemId: 'item_a', variantId: null, lotId: 'lot_a' };

const moved = (
  movementId: string,
  movementType: string,
  line: { value: string; reversalOf?: string; effect?: 'consumed' | 'produced'; of?: object },
): PostedMovement => ({
  movementId,
  movementType,
  reversalOf: line.reversalOf ?? null,
  lines: [
    {
      ...lot,
      ...line.of,
      stockKeyId: 'key_a',
      effect: line.effect ?? 'other',
      quantity: { value: line.value, unit: 'KGM' },
    },
  ],
});

const brought = moved('m1', 'issue_production', { value: '163' });
const used = moved('m2', 'production', { value: '36.5', effect: 'consumed' });
const returned = moved('m3', 'return_production', { value: '100' });

const left = (...movements: PostedMovement[]) => leftoverOf(movements, lot, 'KGM').value;

describe('what is left of what was brought for an order', () => {
  it('#1506 is what was brought, less what was used and what went back', () => {
    expect(left(brought)).toBe('163');
    expect(left(brought, used, returned)).toBe('26.5');
  });

  it.each([
    [
      'an issue',
      [brought, used, moved('m9', 'reversal', { value: '163', reversalOf: 'm1' })],
      '-36.5',
    ],
    [
      'a consumption',
      [
        brought,
        used,
        moved('m9', 'reversal', { value: '36.5', reversalOf: 'm2', effect: 'consumed' }),
      ],
      '163',
    ],
    [
      'a return',
      [brought, returned, moved('m9', 'reversal', { value: '100', reversalOf: 'm3' })],
      '163',
    ],
  ])('#1506 takes off what a reversal of %s undoes', (_name, movements, expected) => {
    expect(left(...movements)).toBe(expected);
  });

  it('#1506 finds the reversed movement also when it comes later in the list', () => {
    expect(left(moved('m9', 'reversal', { value: '163', reversalOf: 'm1' }), brought)).toBe('0');
  });

  it.each([
    ['another lot', { lotId: 'lot_b' }],
    ['another variant', { variantId: 'variant_a' }],
    ['another item', { itemId: 'item_b' }],
  ])('#1506 leaves out %s', (_name, of) => {
    expect(left(brought, moved('m4', 'issue_production', { value: '50', of }))).toBe('163');
  });

  it('#1506 leaves out what the order made', () => {
    expect(left(brought, moved('m4', 'production', { value: '50', effect: 'produced' }))).toBe(
      '163',
    );
  });

  it('#1506 stops at a reversal of a movement it does not know', () => {
    expect(() => left(moved('m9', 'reversal', { value: '1', reversalOf: 'm1' }))).toThrow('m9');
  });
});
