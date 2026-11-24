import { pingDatabase } from '../src/client';

describe('pingDatabase', () => {
  it('returns false when the database cannot be reached', async () => {
    await expect(pingDatabase('postgresql://loomtiq:loomtiq@127.0.0.1:1/loomtiq')).resolves.toBe(
      false,
    );
  }, 10_000);
});
