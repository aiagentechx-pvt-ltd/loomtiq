import { shelfLifeErrors, trackingErrors } from '@loomtiq/contracts';
import { translate } from '@loomtiq/ui/shell';
import { expiredLotWords } from './expired-lot-words';
import { InventoryCommandFailure } from './http-inventory-command-api';

const { code, message } = shelfLifeErrors.stockExpired;

const wordsFor = (failure: { code: string; fieldMessage?: string }) =>
  expiredLotWords(new InventoryCommandFailure({ message: 'Server words.', ...failure }), translate);

describe('the words for an expired lot', () => {
  it('#1562 TC1 names the lot and its date from the detail of the server', () => {
    expect(wordsFor({ code, fieldMessage: `${message} (L-9, 2026-12-24)` })).toBe(
      'Lot L-9 expired on 24 Dec 2026. Expired stock cannot be used.',
    );
  });

  it('#1562 TC2 has none for another refusal, or for a detail without a lot', () => {
    const otherCode = trackingErrors.lotMismatch.code;

    expect(wordsFor({ code: otherCode, fieldMessage: 'Other. (L-9, 2026-12-24)' })).toBeNull();
    expect(wordsFor({ code, fieldMessage: message })).toBeNull();
    expect(wordsFor({ code })).toBeNull();
  });
});
