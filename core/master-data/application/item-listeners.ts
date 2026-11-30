import type { AppDatabase } from '@loomtiq/db';
import type { ItemChange } from '@loomtiq/contracts';

export type ItemChangeListener = (input: {
  tx: AppDatabase;
  tenantId: string;
  change: ItemChange;
}) => Promise<void>;

/** Host-owned registry: modules never import each other to hear an item change. */
export class ItemChangeListeners {
  private readonly listeners: ItemChangeListener[] = [];

  register(listener: ItemChangeListener): void {
    this.listeners.push(listener);
  }

  async notify(input: {
    tx: AppDatabase;
    tenantId: string;
    change: ItemChange;
  }): Promise<void> {
    for (const listener of this.listeners) {
      await listener(input);
    }
  }
}
