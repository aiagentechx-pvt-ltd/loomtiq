import { describe, expect, it } from 'vitest';
import { en } from '../src/en';
import { translate, translatedCatalogues } from '../src/translate';

describe('shelf-life messages', () => {
  it('#1561 TC1 #1561 TC4 names the lot and its date or minimum, then says what to do', () => {
    const lot = { lot: 'L-9', date: '24 Dec 2026' };

    expect(translate('inventory.refusal.stockExpired', lot)).toBe(
      'Lot L-9 expired on 24 Dec 2026. Expired stock cannot be used.',
    );
    expect(translate('inventory.refusal.receiptLifeTooShort', lot)).toBe(
      'Lot L-9 has too little life left. Its expiry date is 24 Dec 2026. Confirm to receive it anyway.',
    );
    expect(translate('inventory.refusal.receiptLifeNotAccepted', lot)).toBe(
      'Lot L-9 has too little life left. Its expiry date is 24 Dec 2026. It cannot be received.',
    );
    expect(
      translate('shipping.refusal.dispatchLifeTooShort', { lot: 'L-9', minimum: '6 months' }),
    ).toBe('Lot L-9 has less than 6 months of life left. Choose stock with more life.');
  });

  it('#1561 TC1 labels each shelf-life setting', () => {
    expect(translate('settings.shelfLife')).toBe('Shelf life');
    expect(translate('settings.shelfLife.receiptShortLife')).toBe('Short life at receipt');
    expect(translate('settings.shelfLife.dispatchMinLifeAmount')).toBe(
      'Least life left at dispatch',
    );
    expect(translate('settings.shelfLife.dispatchMinLifeUnit')).toBe(
      'Unit of the least life at dispatch',
    );
  });

  it('#1561 TC2 #1561 TC3 stays out of the floor languages and shows no code name', () => {
    const messages = Object.entries(en).filter(([key]) =>
      /shelfLife|LifeTooShort|LifeNotAccepted|stockExpired/.test(key),
    );

    expect(messages).toHaveLength(8);
    for (const [key, text] of messages) {
      expect(text, key).not.toMatch(/[a-z]_[a-z]/);
      for (const catalogue of Object.values(translatedCatalogues)) {
        expect(catalogue).not.toHaveProperty([key]);
      }
    }
  });
});
