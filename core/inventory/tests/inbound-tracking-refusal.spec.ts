import { inventoryCommandErrors } from '@loomtiq/contracts';
import { refuseLotOrHandlingUnit } from '../application/line-support';

describe('lots and handling units on an inbound line', () => {
  it('INV-M2-T02b refuses a lot at its field and a handling unit at its field', () => {
    expect(() => refuseLotOrHandlingUnit('lines.0', { lot: { code: 'LOT-1' } })).toThrow(
      expect.objectContaining({
        refusalCode: inventoryCommandErrors.notSupportedYet.code,
        fields: [
          expect.objectContaining({
            field: 'lines.0.lot',
            message: expect.stringContaining('(lot)'),
          }),
        ],
      }),
    );
    expect(() =>
      refuseLotOrHandlingUnit('lines.0', {
        handlingUnit: { code: 'HU-1', typeKey: 'type_box' },
      }),
    ).toThrow(
      expect.objectContaining({
        refusalCode: inventoryCommandErrors.notSupportedYet.code,
        fields: [
          expect.objectContaining({
            field: 'lines.0.handlingUnit',
            message: expect.stringContaining('(handlingUnit)'),
          }),
        ],
      }),
    );
    expect(() => refuseLotOrHandlingUnit('lines.0', {})).not.toThrow();
  });
});
