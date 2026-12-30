import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './schema.ts',
    './claim-schema.ts',
    './declared-package-schema.ts',
    './gate-pass-schema.ts',
    './line-progress-schema.ts',
    './received-unit-schema.ts',
    './unloading-schema.ts',
  ],
  out: './migrations',
  schemaFilter: ['purchasing'],
  strict: true,
  verbose: true,
});
