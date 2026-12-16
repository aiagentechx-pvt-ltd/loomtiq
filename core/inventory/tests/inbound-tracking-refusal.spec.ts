import { inventoryCommandErrors } from '@loomtiq/contracts';
import { refuseHandlingUnit } from '../application/line-support';

describe('handling units on an inbound line', () => {
  it('INV-M2-T09 TC10 a handling unit is still not_supported_yet', () => {
    expect(() =>
      refuseHandlingUnit('lines.0', {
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
    expect(() => refuseHandlingUnit('lines.0', {})).not.toThrow();
  });
});
