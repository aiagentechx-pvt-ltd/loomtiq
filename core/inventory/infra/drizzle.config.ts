import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './schema.ts',
    './handling-unit-schema.ts',
    './movement-schema.ts',
    './attribute-value-schema.ts',
    './material-request-schema.ts',
    './stock-count-schema.ts',
    './place-rule-schema.ts',
    './outbox-schema.ts',
  ],
  out: './migrations',
  schemaFilter: ['inventory'],
  strict: true,
  verbose: true,
});
