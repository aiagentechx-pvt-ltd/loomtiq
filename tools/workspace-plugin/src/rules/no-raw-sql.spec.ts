import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from './no-raw-sql.mjs';

const tester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    ecmaVersion: 2022,
    sourceType: 'module',
  },
});

tester.run('loomtiq/no-raw-sql', rule, {
  valid: [
    {
      filename: 'src/health/health.sql-escape.ts',
      code: "export const ping = (client: { query: (sql: string) => Promise<unknown> }) => client.query('SELECT 1');",
    },
    {
      filename: 'src/labels.ts',
      code: "export const label = 'select a branch';",
    },
    {
      filename: 'src/dom.ts',
      code: "export const node = (element: { querySelector: (selector: string) => unknown }) => element.querySelector('.row');",
    },
  ],
  invalid: [
    {
      filename: 'src/report.ts',
      code: "export const rows = (client: { query: (sql: string) => Promise<unknown> }) => client.query('SELECT * FROM master_data.company');",
      errors: [{ messageId: 'rawSql' }],
    },
    {
      filename: 'src/report.ts',
      code: 'export const rows = (sql: (text: TemplateStringsArray) => unknown) => sql`SELECT id FROM orders.order`;',
      errors: [{ messageId: 'rawSql' }],
    },
  ],
});
