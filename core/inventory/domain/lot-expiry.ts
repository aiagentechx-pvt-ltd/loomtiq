/** Where a lot's expiry date came from (ADR-0038 D2): given with the lot, or worked out from a date plus the shelf life. */
export const expirySources = ['stated', 'from_manufacture', 'from_receipt'] as const;
