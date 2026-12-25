import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./schema.ts', './order-schema.ts', './floor-schema.ts'],
  out: './migrations',
  schemaFilter: ['production'],
  strict: true,
  verbose: true,
});
