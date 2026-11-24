import { describe, expect, it } from 'vitest';
import { diffConflict } from './conflict-diff';

const fields = [
  { name: 'title', label: 'Title' },
  { name: 'code', label: 'Code' },
];

describe('conflict diff', () => {
  it('marks a field only the other writer changed, and keeps the previous value', () => {
    const diff = diffConflict({
      loaded: { title: 'Sew', code: 'N-1' },
      draft: { title: 'Sew', code: 'N-1' },
      server: { title: 'Cut', code: 'N-1' },
      fields,
    });
    expect(diff[0]).toMatchObject({
      id: 'title',
      latest: 'Cut',
      userEdited: false,
      serverChanged: true,
      previous: 'Sew',
    });
    expect(diff[1]).toMatchObject({ userEdited: false, serverChanged: false });
  });

  it('keeps the user value beside the latest value when both sides changed', () => {
    const diff = diffConflict({
      loaded: { title: 'Harbour', code: 'N-1' },
      draft: { title: 'Harbour Textiles', code: 'N-1' },
      server: { title: 'Harbour Note', code: 'N-1' },
      fields,
    });
    expect(diff[0]).toMatchObject({
      latest: 'Harbour Note',
      userValue: 'Harbour Textiles',
      userEdited: true,
      serverChanged: true,
      previous: undefined,
    });
  });

  it('lists a user edit the server did not touch', () => {
    const diff = diffConflict({
      loaded: { title: 'Harbour', code: 'N-1' },
      draft: { title: 'Harbour', code: 'N-2' },
      server: { title: 'Harbour', code: 'N-1' },
      fields,
    });
    expect(diff[1]).toMatchObject({
      userEdited: true,
      serverChanged: false,
      userValue: 'N-2',
      latest: 'N-1',
    });
  });
});
