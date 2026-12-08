import type { MockInstance } from 'vitest';
import type { AppDatabase } from '@loomtiq/db';
import { database } from './command-fixture';

/** How many selects `read` runs in the transactions it opens on the database it is given. */
export async function selectsRunBy(read: (db: AppDatabase) => Promise<unknown>): Promise<number> {
  const selects: MockInstance[] = [];
  const counting = new Proxy(database.app, {
    get(target, property) {
      if (property !== 'transaction') {
        return Reflect.get(target, property);
      }
      return (...[run, config]: Parameters<AppDatabase['transaction']>) =>
        target.transaction((tx) => {
          selects.push(vi.spyOn(tx, 'select'), vi.spyOn(tx, 'selectDistinct'));
          return run(tx);
        }, config);
    },
  });
  await read(counting);
  return selects.reduce((total, spy) => total + spy.mock.calls.length, 0);
}
