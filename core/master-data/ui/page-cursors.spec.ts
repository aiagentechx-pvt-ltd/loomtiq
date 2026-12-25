import { PageCursors } from './page-cursors';

describe('cursors of the item list', () => {
  it('#1470 TC3 gives each page the last code of the page before, and forgets them on a new filter', () => {
    const cursors = new PageCursors();
    expect(cursors.cursorOf('all', 1)).toBeNull();
    cursors.remember('all', 1, 'A-9');
    cursors.cursorOf('all', 2);
    cursors.remember('all', 2, 'B-9');

    expect([2, 3, 2].map((page) => cursors.cursorOf('all', page))).toEqual(['A-9', 'B-9', 'A-9']);
    expect(cursors.cursorOf('search', 2)).toBeNull();
  });

  it('#1470 TC3 ignores a late answer to a filter that has changed since', () => {
    const cursors = new PageCursors();
    cursors.cursorOf('old', 1);
    cursors.cursorOf('new', 1);
    cursors.remember('old', 1, 'A-9');

    expect(cursors.cursorOf('new', 2)).toBeNull();
  });
});
