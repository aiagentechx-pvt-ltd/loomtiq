import { labellingErrors } from '@loomtiq/contracts';
import { LabellingRefusal } from '../application/refusal';

describe('labelling refusals', () => {
  it('PRT-05 TC2 an address refusal carries the contract code and names the address', () => {
    const refusal = new LabellingRefusal(
      labellingErrors.printerAddressNotAllowed,
      'host',
      '10.9.9.9',
    );
    expect(refusal.status).toBe(400);
    expect(refusal.toBody()).toMatchObject({
      code: 'printer_address_not_allowed',
      message: labellingErrors.printerAddressNotAllowed.message,
      fields: [{ field: 'host', message: expect.stringContaining('10.9.9.9') }],
    });
  });

  it('PRT-05 TC3 printing that is not set up carries its own code', () => {
    const refusal = new LabellingRefusal(labellingErrors.printingNotConfigured, 'host', '10.9.9.9');
    expect(refusal.toBody().code).toBe('printing_not_configured');
  });

  it('PRT-05 TC6 a printer that is not found answers 404 with its code', () => {
    const refusal = new LabellingRefusal(labellingErrors.printerNotFound, 'printerId', 'p-1');
    expect(refusal.status).toBe(404);
    expect(refusal.toBody().code).toBe('printer_not_found');
  });
});
