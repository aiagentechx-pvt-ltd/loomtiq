import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const migration = join(__dirname, '../infra/migrations/0037_item_copy_item_class.sql');

describe('the item class column', () => {
  it('#1456 TC4 is added empty and changes no existing copy', () => {
    const statements = readFileSync(migration, 'utf8').split('--> statement-breakpoint');

    expect(statements).toHaveLength(2);
    expect(statements[0]?.trim()).toBe(
      'ALTER TABLE "inventory"."item_copy" ADD COLUMN "item_class" text;',
    );
    expect(statements[1]).toMatch(/^\s*ALTER TABLE "inventory"\."item_copy" ADD CONSTRAINT /);
  });
});
