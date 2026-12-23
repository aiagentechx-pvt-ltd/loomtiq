import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const instructions = readFileSync(join(__dirname, '../Dockerfile'), 'utf8').split('\n');

function lineOf(pattern: RegExp): number {
  return instructions.findIndex((line) => pattern.test(line));
}

describe('API image', () => {
  it('#151 TC1 starts the API as the non-root node user', () => {
    const userLines = instructions.filter((line) => line.startsWith('USER '));

    expect(userLines).toEqual(['USER node']);
    expect(lineOf(/^USER node$/)).toBeLessThan(lineOf(/^CMD /));
  });

  it('#151 TC2 gives the node user the uploaded files folder before it drops root', () => {
    const ownsFilesFolder = lineOf(/chown node:node "?\$FILE_STORAGE_PATH"?/);

    expect(ownsFilesFolder).toBeGreaterThan(lineOf(/^ENV FILE_STORAGE_PATH=/));
    expect(ownsFilesFolder).toBeLessThan(lineOf(/^USER node$/));
  });

  it('#151 TC3 checks its own health on the port the API listens on', () => {
    const healthCheck = instructions.slice(lineOf(/^HEALTHCHECK /)).join('\n');

    expect(healthCheck).toMatch(/^HEALTHCHECK /);
    expect(healthCheck).toContain('process.env.PORT');
    expect(healthCheck).toContain('/health/live');
  });
});
