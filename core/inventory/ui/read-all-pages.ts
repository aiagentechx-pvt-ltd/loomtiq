/** Reads every page, one after the other. For a list that must be complete before it is sorted. */
export async function readAllPages<Page extends { nextPageToken: string | null }>(
  readPage: (pageToken: string | undefined) => Promise<Page>,
): Promise<[Page, ...Page[]]> {
  const firstPage = await readPage(undefined);
  const nextPages: Page[] = [];
  let { nextPageToken } = firstPage;
  while (nextPageToken !== null) {
    const page = await readPage(nextPageToken);
    nextPages.push(page);
    nextPageToken = page.nextPageToken;
  }
  return [firstPage, ...nextPages];
}
