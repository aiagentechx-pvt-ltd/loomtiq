import { ESLint } from 'eslint';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

function findWorkspaceRoot(): string {
  let dir = process.cwd();
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(dir, 'nx.json'))) {
      return dir;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new Error('nx.json was not found from the test working directory');
}

describe('platform/i18n lint', () => {
  const workspaceRoot = findWorkspaceRoot();
  const eslint = new ESLint({
    cwd: workspaceRoot,
    ignore: false,
  });

  beforeAll(async () => {
    await eslint.lintText('export const warmup = 1;\n', {
      filePath: resolve(workspaceRoot, 'platform/i18n/src/warmup.for-spec.ts'),
    });
  }, 60_000);

  it('F01a TC3 fails lint when a source file imports react', async () => {
    const [result] = await eslint.lintText(
      "import { useState } from 'react';\nexport const value = useState;\n",
      {
        filePath: resolve(workspaceRoot, 'platform/i18n/src/forbidden-react.for-spec.ts'),
      },
    );
    const output = (result?.messages ?? [])
      .map((message) => `${message.ruleId ?? 'fatal'}: ${message.message}`)
      .join('\n');
    const status = (result?.errorCount ?? 0) + (result?.fatalErrorCount ?? 0);
    expect(status).toBeGreaterThan(0);
    expect(output).toMatch(/outside itself|no-restricted-imports/i);
  });
});
