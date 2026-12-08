import { purchasingCommandErrors } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { httpWriteFailure } from '../api/write-error.filter';
import { PurchasingRefusal } from '../application/errors';

describe('a refusal reaches the client with its own code', () => {
  it('PUR-T08b TC8 maps a coded refusal to its code, its contract message and 422', () => {
    const refusal = new PurchasingRefusal(purchasingCommandErrors.unitUnknown, [
      { field: 'lines.0.quantity', detail: 'BOX' },
    ]);
    expect(httpWriteFailure(refusal)).toEqual({
      status: 422,
      body: {
        code: 'unit_unknown',
        message: purchasingCommandErrors.unitUnknown.message,
        fields: [
          {
            field: 'lines.0.quantity',
            message: `${purchasingCommandErrors.unitUnknown.message} (BOX)`,
          },
        ],
      },
    });
  });

  it('PUR-T08b TC8 keeps WRITE-001 for a plain write error', () => {
    const plain = new WriteError(WriteErrorCode.invalid, 'The request is not valid.');
    expect(httpWriteFailure(plain)).toMatchObject({ status: 400, body: { code: 'WRITE-001' } });
  });

  it('PUR-T08b TC8 gives every error the save, submit, void and confirm commands raise a message', () => {
    const raised = [
      purchasingCommandErrors.supplierInactive,
      purchasingCommandErrors.purchaseOrderNotOpen,
      purchasingCommandErrors.purchaseOrderLineClosed,
      purchasingCommandErrors.unitNotAllowed,
      purchasingCommandErrors.expectedReceiptVoided,
      purchasingCommandErrors.expectedReceiptInUse,
      purchasingCommandErrors.tooManyDecimals,
      purchasingCommandErrors.unitUnknown,
      purchasingCommandErrors.packagesDoNotAddUp,
      purchasingCommandErrors.packageTypeUnknown,
    ];
    for (const error of raised) {
      expect(error.message.length).toBeGreaterThan(0);
    }
  });
});
