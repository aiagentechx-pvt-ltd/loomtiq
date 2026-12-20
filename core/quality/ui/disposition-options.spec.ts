import { describe, expect, it } from 'vitest';
import { dispositionChoices, dispositionOptions, isDecidable } from './disposition-options';

describe('disposition options', () => {
  it('INS-U8 TC1 lists the five choices in the order of the mockup', () => {
    expect(dispositionOptions.map((option) => option.choice)).toEqual([
      'release',
      'partial',
      'hold',
      'reject',
      'concession',
    ]);
    expect(dispositionOptions.map((option) => option.choice)).toEqual([...dispositionChoices]);
  });

  it('INS-U8 TC1 lets only release and reject decide', () => {
    expect(dispositionChoices.filter(isDecidable)).toEqual(['release', 'reject']);
  });
});
