/** The page token is the offset of the next row, as a string. */
function offsetOf(pageToken: string | undefined): number {
  if (pageToken === undefined) {
    return 0;
  }
  const offset = Number.parseInt(pageToken, 10);
  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`The page token "${pageToken}" is not an offset into these rows.`);
  }
  return offset;
}

/** For in-memory APIs and tests: one page of `rows`, in the shape a cursor-paged API returns. */
export function memoryPage<Row>(
  rows: readonly Row[],
  pageToken: string | undefined,
  pageSize: number,
) {
  const start = offsetOf(pageToken);
  const end = start + pageSize;
  return { rows: rows.slice(start, end), nextPageToken: end < rows.length ? String(end) : null };
}
