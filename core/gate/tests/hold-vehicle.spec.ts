import { gateStopErrors } from '@loomtiq/contracts';
import { assertKnownReason } from '../application/stop-reasons';

describe('the reason of a stop', () => {
  it('#1999 TC8 refuses every reason when the host lists none', () => {
    expect(() => assertKnownReason({}, { reasonCode: 'papers_missing' })).toThrow(
      expect.objectContaining({
        refusal: gateStopErrors.stopReasonUnknown,
        fields: [expect.objectContaining({ field: 'reasonCode' })],
      }),
    );
  });
});
