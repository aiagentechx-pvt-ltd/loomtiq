/** Each id is one parameter, and PostgreSQL takes at most 65,535 of them in one statement. */
const MAX_IDS_PER_STATEMENT = 10_000;

/** Runs a query over any number of ids, one statement per chunk; no statement for no ids. */
export async function queryInChunks<Row>(
  ids: readonly string[],
  queryChunk: (chunk: string[]) => Promise<Row[]>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = 0; start < ids.length; start += MAX_IDS_PER_STATEMENT) {
    const found = await queryChunk(ids.slice(start, start + MAX_IDS_PER_STATEMENT));
    // One by one: a chunk of ids can give more rows than one call takes as arguments.
    for (const row of found) {
      rows.push(row);
    }
  }
  return rows;
}
