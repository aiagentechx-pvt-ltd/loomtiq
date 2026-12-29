/** What every demo roll holds. The pack's roll type asks the supplier for the length. */
export const demoRoll = {
  typeKey: 'roll',
  value: '91',
  attributes: [{ code: 'actual_length', value: '91', unit: 'MTR', source: 'supplier' }],
} as const;

/**
 * Rolls the seed receives itself, because the web app does not record rolls on a receipt. They
 * wait at the inspection area as one request, so the web app alone can show their inspection.
 */
export const demoReceivedRollOrder = {
  supplierCode: 'SUP-BG-01',
  orderDaysBeforeToday: 3,
  arrivalDaysFromToday: 0,
  vehicleRef: 'DHAKA-METRO-TA-1105',
  deliveryNoteRef: 'DN-ROLLS-1',
  note: 'Twill in rolls, received and waiting for inspection',
  lines: [
    {
      itemCode: 'FAB-TWL-01',
      value: '273',
      unitPrice: '520.00',
      packages: {
        ...demoRoll,
        labels: ['TWL-ROLL-4', 'TWL-ROLL-5', 'TWL-ROLL-6'],
        lotCode: 'TWL-LOT-2',
      },
    },
  ],
  /** The pallet code is outside the seeded pallet series, whose first numbers stay free. */
  receivedInto: { locationCode: 'INS-01', pallet: { code: 'TWL-PALLET-1', typeKey: 'pallet' } },
} as const;

/** Rolls the seed receives itself and starts to inspect: enough of them to inspect only a part. */
export const demoSampledRollOrder = {
  supplierCode: 'SUP-BG-01',
  orderDaysBeforeToday: 3,
  arrivalDaysFromToday: 0,
  vehicleRef: 'DHAKA-METRO-TA-1106',
  deliveryNoteRef: 'DN-ROLLS-2',
  note: 'Poplin in rolls, received, with a sample to inspect',
  lines: [
    {
      itemCode: 'FAB-POP-01',
      value: '910',
      unitPrice: '380.00',
      packages: {
        ...demoRoll,
        labels: [
          'POP-ROLL-01',
          'POP-ROLL-02',
          'POP-ROLL-03',
          'POP-ROLL-04',
          'POP-ROLL-05',
          'POP-ROLL-06',
          'POP-ROLL-07',
          'POP-ROLL-08',
          'POP-ROLL-09',
          'POP-ROLL-10',
        ],
        lotCode: 'POP-LOT-1',
      },
    },
  ],
  /** The pallet code is outside the seeded pallet series, whose first numbers stay free. */
  receivedInto: { locationCode: 'INS-01', pallet: { code: 'POP-PALLET-1', typeKey: 'pallet' } },
} as const;
