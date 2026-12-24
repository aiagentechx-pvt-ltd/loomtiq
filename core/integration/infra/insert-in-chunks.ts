/** Below PostgreSQL's 65,535 parameters in one statement, for every table of this module. */
const ROWS_PER_INSERT = 1000;

export async function insertInChunks<Row>(
  rows: readonly Row[],
  insertChunk: (chunk: Row[]) => Promise<unknown>,
): Promise<void> {
  for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
    await insertChunk(rows.slice(start, start + ROWS_PER_INSERT));
  }
}
