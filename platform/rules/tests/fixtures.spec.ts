import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll } from 'vitest';
import {
  assertDecimalsUnchanged,
  assertDecisionDocument,
  checkDecisionDocument,
  decisionTemplates,
  disposeRulesSandbox,
  getRulesSandbox,
  prepareDecisionInput,
} from '../src';

interface CaseFile {
  cases: { name: string; input: Record<string, unknown>; expect: Record<string, unknown> }[];
}

const directory = join(dirname(fileURLToPath(import.meta.url)), '../src/templates');
const caseFiles = readdirSync(directory).filter((name) => name.endsWith('.cases.json'));

afterAll(() => disposeRulesSandbox());

describe('decision fixtures', () => {
  it('ships a cases file for every template and no orphan cases file', () => {
    expect(caseFiles.map((name) => name.replace('.cases.json', '')).sort()).toEqual(
      decisionTemplates.map((template) => template.key).sort(),
    );
    expect(decisionTemplates.map((template) => template.key).sort()).toEqual([
      'approval.routing',
      'date.policy',
    ]);
  });

  it.each(decisionTemplates.map((template) => [template.key, template] as const))(
    '%s is a valid decision table',
    async (_key, template) => {
      expect(() => assertDecisionDocument(template.content)).not.toThrow();
      await expect(checkDecisionDocument(template.content)).resolves.toBeUndefined();
    },
  );

  it.each(decisionTemplates.map((template) => [template.key, template] as const))(
    'every case of %s evaluates to its expected result',
    async (key, template) => {
      const file = JSON.parse(
        readFileSync(join(directory, `${key}.cases.json`), 'utf8'),
      ) as CaseFile;
      expect(file.cases.length).toBeGreaterThan(0);
      for (const testCase of file.cases) {
        const prepared = prepareDecisionInput(testCase.input);
        const result = (await getRulesSandbox().evaluate(template.content, prepared)) as Record<string, unknown>;
        assertDecimalsUnchanged(prepared, result as Record<string, unknown>);
        for (const [field, value] of Object.entries(testCase.expect)) {
          expect(result[field], `${key} / ${testCase.name} / ${field}`).toEqual(value);
        }
      }
    },
  );
});
