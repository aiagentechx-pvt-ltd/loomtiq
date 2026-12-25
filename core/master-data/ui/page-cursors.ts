/**
 * The server gives the next page by the last code of the page before, and the list asks by page
 * number. The pager moves one page at a time, so the cursor of every page it can ask for is known.
 */
export class PageCursors {
  private filterKey = '';
  private readonly afterCodeByPage = new Map<number, string>();

  /** The cursor of a page. A changed filter starts over. */
  cursorOf(filterKey: string, page: number): string | null {
    if (filterKey !== this.filterKey) {
      this.filterKey = filterKey;
      this.afterCodeByPage.clear();
    }
    return this.afterCodeByPage.get(page) ?? null;
  }

  /** Keeps the cursor of the page after `page`, unless the filter has changed since it was asked. */
  remember(filterKey: string, page: number, nextAfterCode: string | null): void {
    if (filterKey === this.filterKey && nextAfterCode !== null) {
      this.afterCodeByPage.set(page + 1, nextAfterCode);
    }
  }
}
