/**
 * The commands whose id can come from a supplier's or another system's document number. The same
 * document can arrive again at any time, so the host never prunes their command receipts.
 * Pruning goes by type, so the receipts of expected receipts entered by hand are kept too.
 */
export const documentCommandTypes: readonly string[] = [
  'purchasing.import_purchase_order',
  'purchasing.save_expected_receipt',
  'purchasing.submit_expected_receipt',
];
