import { ESLint } from 'eslint';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('platform/tokens lint', () => {
  const eslint = new ESLint({ cwd: workspaceRoot, ignore: false });

  beforeAll(async () => {
    await eslint.lintText('export const warmup = 1;\n', {
      filePath: resolve(workspaceRoot, 'platform/tokens/src/warmup.for-spec.ts'),
    });
  }, 60_000);

  it('F01b TC3 fails lint when a source file imports react', async () => {
    const [result] = await eslint.lintText(
      "import type { FC } from 'react';\nexport const Mark: FC = () => null;\n",
      {
        filePath: resolve(workspaceRoot, 'platform/tokens/src/forbidden-react.for-spec.ts'),
      },
    );
    const messages = (result?.messages ?? []).map((message) => message.message).join('\n');
    const errors = (result?.errorCount ?? 0) + (result?.fatalErrorCount ?? 0);
    expect(errors).toBeGreaterThan(0);
    expect(messages).toMatch(/@loomtiq\/tokens imports nothing outside itself/i);
  });
});
