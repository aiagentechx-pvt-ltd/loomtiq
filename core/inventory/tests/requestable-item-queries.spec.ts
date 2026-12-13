import { describe, expect, it } from 'vitest';
import { escapeLikeTerm } from '../infra/requestable-item-queries';

describe('requestable item search', () => {
  it.each([
    ['plain', 'plain'],
    ['50%', '50\\%'],
    ['item_a', 'item\\_a'],
    ['a\\b', 'a\\\\b'],
  ])('INS-T02 TC2 escapes %s so wildcards match themselves', (term, escaped) => {
    expect(escapeLikeTerm(term)).toBe(escaped);
  });
});
