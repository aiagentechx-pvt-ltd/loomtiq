import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');

describe('master-data row level security', () => {
  it('MD-T01 TC11 embeds the tenant policy from platform/tenancy', () => {
    }
  });
});
