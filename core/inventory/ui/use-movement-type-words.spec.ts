import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { movementTypeWordKeys } from './use-movement-type-words';

// A screen may not import the server's domain, so the test reads the keys from its source.
const domainSource = readFileSync(join(__dirname, '../domain/movement-type.ts'), 'utf8');
const coreTypeKeys = [...domainSource.matchAll(/^ {4}key: '([a-z_]+)'/gm)].map(([, key]) => key);

describe('movement type words', () => {
  it('#1957 TC2 has words for every kind', () => {
    expect(coreTypeKeys).toContain('receipt');
    expect([...movementTypeWordKeys.keys()].sort()).toEqual(coreTypeKeys.sort());
  });
});
