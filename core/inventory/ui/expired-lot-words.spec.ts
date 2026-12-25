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

  it('#1562 TC1 reads a lot code that holds brackets itself', () => {
    expect(wordsFor({ code, fieldMessage: `${message} (B12(A), 2026-12-24)` })).toBe(
      'Lot B12(A) expired on 24 Dec 2026. Expired stock cannot be used.',
    );
  });

  it('#1562 TC2 gives no words for a refusal with another code', () => {
    const otherCode = trackingErrors.lotMismatch.code;

    expect(wordsFor({ code: otherCode, fieldMessage: 'Other. (L-9, 2026-12-24)' })).toBeNull();
  });

  it('#1562 TC2 gives no words when the detail names no lot', () => {
    expect(wordsFor({ code, fieldMessage: message })).toBeNull();
    expect(wordsFor({ code })).toBeNull();
  });
});
