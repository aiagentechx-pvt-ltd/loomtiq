import { Pool } from 'pg';
import { isJobsStarted, startJobs, type JobsIdentity } from '../src';

const identity: JobsIdentity = {
  applicationName: 'test-api',
  applicationVersion: 'test-workflows-1',
  executorId: 'test-api',
};

describe('job names from the host', () => {
  it.each(['applicationName', 'applicationVersion', 'executorId'] as const)(
    'refuses to start without %s, and names it',
    async (field) => {
      const pool = new Pool();
      await expect(
        startJobs({ pool, register: () => undefined, identity: { ...identity, [field]: '  ' } }),
      ).rejects.toThrow(`identity.${field}`);
      expect(isJobsStarted()).toBe(false);
      await pool.end();
    },
  );
});
