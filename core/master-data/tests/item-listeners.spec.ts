import { ItemChangeListeners, type ItemChangeListener } from '../application/item-listeners';
import type { ItemChange } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';

describe('ItemChangeListeners', () => {
  it('MD-T01b TC12 calls listeners in order, one at a time, and stops on the first error', async () => {
    const order: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first: ItemChangeListener = async () => {
      order.push('first-start');
      await firstGate;
      order.push('first-done');
    };
    const second: ItemChangeListener = async () => {
      order.push('second');
    };
    const failing: ItemChangeListener = async () => {
      order.push('fail');
      throw new Error('listener failed');
    };
    const never: ItemChangeListener = async () => {
      order.push('never');
    };

    const listeners = new ItemChangeListeners();
    listeners.register(first);
    listeners.register(second);
    const input = {
      tx: {} as AppDatabase,
      tenantId: 'tenant',
      change: { item: { id: 'item' }, variant: null } as unknown as ItemChange,
    };

    const run = listeners.notify(input);
    expect(order).toEqual(['first-start']);
    releaseFirst?.();
    await run;
    expect(order).toEqual(['first-start', 'first-done', 'second']);

    const failingSet = new ItemChangeListeners();
    failingSet.register(failing);
    failingSet.register(never);
    await expect(failingSet.notify(input)).rejects.toThrow('listener failed');
    expect(order).toEqual(['first-start', 'first-done', 'second', 'fail']);

    const empty = new ItemChangeListeners();
    await expect(empty.notify(input)).resolves.toBeUndefined();
  });
});
