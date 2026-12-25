import { dispatchErrors, shelfLifeErrors } from '@loomtiq/contracts';
import { WriteErrorCode } from '@loomtiq/write';
import { refuseWith, ShippingRefusal } from '../application/refusal';

describe('shipping refusals', () => {
  it('FGD-T05 TC1 carries the dispatch code and names the value in the detail', () => {
    let refusal: unknown;
    try {
      refuseWith(dispatchErrors.dispatchStockGone, 'dispatchId', 'DSP-00001');
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(ShippingRefusal);
    if (!(refusal instanceof ShippingRefusal)) {
      throw new Error('expected a shipping refusal');
    }
    const body = refusal.toBody();
    expect(body.code).toBe('dispatch_stock_gone');
    expect(body.message).toBe(dispatchErrors.dispatchStockGone.message);
    expect(JSON.stringify(body)).toContain('DSP-00001');
  });

  it.each([shelfLifeErrors.stockExpired, shelfLifeErrors.dispatchLifeTooShort])(
    '#1556 TC1 $code travels as an invalid request under its own code',
    (error) => {
      const refusal = new ShippingRefusal(error, 'dispatchId', 'DSP-00001');

      expect(refusal.code).toBe(WriteErrorCode.invalid);
      expect(refusal.toBody()).toMatchObject({ code: error.code, message: error.message });
    },
  );

  it('FGD-T05 TC1 gives a missing dispatch the not-found status', () => {
    const refusal = new ShippingRefusal(dispatchErrors.dispatchNotFound, 'dispatchId', 'x');
    expect(refusal.code).toBe(WriteErrorCode.notFound);
  });
});
