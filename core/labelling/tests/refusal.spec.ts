import { labellingErrors } from '@loomtiq/contracts';
import { LabellingRefusal, printFlowErrors } from '../application/refusal';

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

  it.each([
    [labellingErrors.alreadyPrinted, 409],
    [labellingErrors.printerUnreachable, 409],
    [labellingErrors.subjectNotFound, 404],
    [labellingErrors.labelTemplateSizeMismatch, 400],
    [printFlowErrors.printJobTooLarge, 400],
    [printFlowErrors.labelValueMissing, 400],
  ])('PRT-06 the print refusal $code carries its own code and status', (refusal, status) => {
    const refused = new LabellingRefusal(refusal, 'subjects', 'HU-000001');
    expect(refused.status).toBe(status);
    expect(refused.toBody()).toMatchObject({
      code: refusal.code,
      fields: [{ field: 'subjects', message: expect.stringContaining('HU-000001') }],
    });
  });
});
