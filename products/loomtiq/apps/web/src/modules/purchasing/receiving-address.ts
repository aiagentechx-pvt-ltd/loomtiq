/** The receiving page of an expected receipt, on the goods receipt named when there is one. */
export function receivingAddress(expectedReceiptId: string, goodsReceiptId: string | null): string {
  const path = `/purchasing/receiving/${encodeURIComponent(expectedReceiptId)}`;
  return goodsReceiptId === null
    ? path
    : `${path}?goodsReceipt=${encodeURIComponent(goodsReceiptId)}`;
}
