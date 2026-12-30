import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './schema.ts',
    './result-schema.ts',
    './outbox-schema.ts',
    './supplier-period-schema.ts',
  ],
  out: './migrations',
  schemaFilter: ['quality'],
  strict: true,
  verbose: true,
});
