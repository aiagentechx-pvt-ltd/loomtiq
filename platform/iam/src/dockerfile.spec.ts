import { readFileSync } from 'node:fs';

const instructions = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8').split('\n');

function lineOf(pattern: RegExp): number {
  return instructions.findIndex((line) => pattern.test(line));
}

describe('IAM image', () => {
  it('#152 TC1 starts IAM as the non-root node user', () => {
    const userLines = instructions.filter((line) => line.startsWith('USER '));

    expect(userLines).toEqual(['USER node']);
    expect(lineOf(/^USER node$/)).toBeLessThan(lineOf(/^CMD /));
  });

  it('#152 TC2 checks its own health on the port IAM listens on', () => {
    const healthCheck = instructions.slice(lineOf(/^HEALTHCHECK /)).join('\n');

    expect(healthCheck).toMatch(/^HEALTHCHECK /);
    expect(healthCheck).toContain('process.env.IAM_PORT');
    expect(healthCheck).toContain('/health');
  });
});
