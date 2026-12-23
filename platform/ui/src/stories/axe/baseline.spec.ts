import { describe, expect, it } from 'vitest';
import { baselineProblems } from './baseline';

const baseline = { 'Board/Empty': ['empty-heading'] };
const emptyHeading = { rule: 'empty-heading', selector: 'h2' };

describe('axe baseline of the kit stories', () => {
  it('#129 TC2 a rule the baseline does not list is a problem that names story, rule and element', () => {
    const findings = [emptyHeading, { rule: 'button-name', selector: '.lq-close' }];

    expect(baselineProblems('Board/Empty', findings, baseline)).toEqual([
      'Board/Empty breaks the axe rule button-name at .lq-close.',
    ]);
  });

  it('#129 TC4 a listed rule that no longer breaks has to leave the baseline', () => {
    expect(baselineProblems('Board/Empty', [], baseline)).toEqual([
      'Board/Empty no longer breaks empty-heading: remove it from stories-axe-baseline.json.',
    ]);
  });

  it('#129 a story that breaks only its listed rules has no problem', () => {
    expect(baselineProblems('Board/Empty', [emptyHeading], baseline)).toEqual([]);
  });
});
