import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { RefusalAtFields } from '../application/refusal';

class RefusedElsewhere extends WriteError {
  override readonly status = 422;

  override toBody() {
    return { ...super.toBody(), code: 'number_taken', message: 'The number is taken.' };
  }
}

describe('a refusal of another module at the fields of this request', () => {
  it('#1510 keeps the code, the words and the status, and changes only the fields', () => {
    const refused = new RefusedElsewhere(WriteErrorCode.invalid, 'Refused.', {
      fields: [{ field: 'number', message: 'INSP-00001' }],
    });
    const shown = new RefusalAtFields(refused, [
      { field: 'lines.0', message: 'INSP-00001' },
      { field: 'lines.2', message: 'INSP-00001' },
    ]);
    expect(shown.status).toBe(422);
    expect(shown.toBody()).toEqual({
      code: 'number_taken',
      message: 'The number is taken.',
      fields: [
        { field: 'lines.0', message: 'INSP-00001' },
        { field: 'lines.2', message: 'INSP-00001' },
      ],
    });
  });
});
