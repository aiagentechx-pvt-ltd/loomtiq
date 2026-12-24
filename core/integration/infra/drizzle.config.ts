import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./schema.ts', './delivery-schema.ts', './reconciliation-schema.ts'],
  out: './migrations',
  schemaFilter: ['integration'],
  strict: true,
  verbose: true,
});
