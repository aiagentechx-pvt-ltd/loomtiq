import { reportedOf, type PostedMovement } from '../domain';

const stockKeyId = 'key_a';
const main = { itemId: 'item_main', variantId: null };
const variant = { itemId: 'item_main', variantId: 'variant_a' };

const report = (movementId: string, value: string, change: Partial<PostedMovement> = {}) => ({
  movementId,
  movementType: 'production',
  reversalOf: null,
  lines: [
    {
      ...main,
      lotId: null,
      stockKeyId,
      effect: 'produced' as const,
      quantity: { value, unit: 'KGM' },
    },
    {
      ...variant,
      lotId: null,
      stockKeyId,
      effect: 'produced' as const,
      quantity: { value: '7', unit: 'KGM' },
    },
    {
      ...main,
      lotId: null,
      stockKeyId,
      effect: 'consumed' as const,
      quantity: { value: '3', unit: 'KGM' },
    },
  ],
  ...change,
});

const reported = (...movements: readonly PostedMovement[]) =>
  reportedOf(movements, main, 'KGM').value;

describe('what was reported of an output', () => {
  it('#1513 TC1 adds up all reports of one output, without its other variants or what was used', () => {
    expect(reported(report('1', '10'), report('2', '5.5'))).toBe('15.5');
  });

  it('#1513 leaves out a report that was reversed, and its reversal', () => {
    const reversal = report('3', '10', { movementType: 'reversal', reversalOf: '1' });
    expect(reported(report('1', '10'), report('2', '5.5'), reversal)).toBe('5.5');
    expect(reported(report('1', '10'), reversal)).toBe('0');
  });
});
