import {
  ledgerQuerySchema,
  locationListQuerySchema,
  scanQuerySchema,
  stockQuerySchema,
} from '../src/inventory-read';
import { requestableItemQuerySchema } from '../src/inventory-requestable-items';
import { unitParentOptionsQuerySchema } from '../src/org-unit';

const NUL_TEXT = 'ab\u0000cd';
const stockKeyId = '0199b2a0-7c31-7abc-8def-000000000010';

const refusals: ReadonlyArray<{
  field: string;
  parse: (text: string) => { success: boolean; error?: { issues: { message: string }[] } };
}> = [
  { field: 'search', parse: (text) => stockQuerySchema.safeParse({ search: text }) },
  { field: 'locationType', parse: (text) => stockQuerySchema.safeParse({ locationType: text }) },
  { field: 'stateKey', parse: (text) => stockQuerySchema.safeParse({ stateKey: text }) },
  {
    field: 'movementType',
    parse: (text) => ledgerQuerySchema.safeParse({ stockKeyId, movementType: text }),
  },
  { field: 'type', parse: (text) => locationListQuerySchema.safeParse({ type: text }) },
  { field: 'search', parse: (text) => locationListQuerySchema.safeParse({ search: text }) },
  { field: 'scanned', parse: (text) => scanQuerySchema.safeParse({ scanned: text }) },
  {
    field: 'search',
    parse: (text) => unitParentOptionsQuerySchema.safeParse({ level: 'region', search: text }),
  },
  { field: 'search', parse: (text) => requestableItemQuerySchema.safeParse({ search: text }) },
];

describe('query text fields', () => {
  it.each(refusals)('#701 TC1 refuses a NUL character in $field and names the field', (entry) => {
    const result = entry.parse(NUL_TEXT);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(entry.field);
  });

  it.each(refusals)('#701 TC1 accepts the same $field without a NUL character', (entry) => {
    expect(entry.parse('abcd').success).toBe(true);
  });
});
