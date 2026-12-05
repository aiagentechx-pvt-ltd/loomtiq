import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { en } from '@loomtiq/ui';
import { webRoutes } from './registry';

/**
 * The public `@loomtiq/master-data` entry loads Nest and `@loomtiq/auth`.
 * Reading the catalogue source keeps this web test off that import chain.
 */
const here = dirname(fileURLToPath(import.meta.url));
const masterDataSource = readFileSync(
  resolve(here, '../../../../../../core/master-data/domain/permissions.ts'),
  'utf8',
);
const orgSource = readFileSync(
  resolve(here, '../../../../../../core/org/domain/permissions.ts'),
  'utf8',
);
const workforceSource = readFileSync(
  resolve(here, '../../../../../../core/workforce/domain/permissions.ts'),
  'utf8',
);
const permissionsSource = [
  masterDataSource,
  orgSource,
  workforceSource,
  readFileSync(
    resolve(here, '../../../../../../core/access/domain/permissions.ts'),
    'utf8',
  ),
  readFileSync(resolve(here, '../../../../../../core/support/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/inventory/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/purchasing/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/quality/domain/permissions.ts'), 'utf8'),
].join('\n');

function catalogueKeys(source: string): string[] {
  return [
    ...source.matchAll(/module:\s*'([^']+)'[\s\S]*?menu:\s*'([^']+)'[\s\S]*?action:\s*'([^']+)'/g),
  ].map((match) => `${match[1]}.${match[2]}.${match[3]}`);
}

describe('route catalogue', () => {
  it('registers permissions that the catalogues publish', async () => {
    const keys = new Set(catalogueKeys(permissionsSource));
    expect(webRoutes.map((route) => route.permission)).toEqual([
      'master-data.organisation.view',
      'master-data.company.view',
      'master-data.branch.view',
      'workforce.employee.view',
      'access.users.view',
      'access.users.view',
      'access.roles.view',
      'access.policy.view',
      'master-data.org-unit.view',
      'master-data.cost-centre.view',
      'access.plan.view',
      'support.tickets.view',
      'inventory.stock.view',
      'inventory.stock.view',
      'purchasing.expected-receipt.view',
      'purchasing.goods-receipt.save',
      'quality.request.view',
      'quality.disposition.save',
    ]);
    for (const route of webRoutes) {
      expect(keys.has(route.permission)).toBe(true);
    }
    for (const route of webRoutes.filter((item) =>
      [
        'inventory/stock',
        'inventory/home',
        'purchasing/inbound',
        'purchasing/receiving/*',
        'quality/worklist',
        'quality/requests/*',
      ].includes(item.path),
    )) {
      await expect(route.lazy()).resolves.toMatchObject({
        default: expect.any(Function),
      });
    }
    for (const screen of ['organisation', 'company', 'branch']) {
      expect(keys.has(`master-data.${screen}.save`)).toBe(true);
      expect(keys.has(`master-data.${screen}.edit`)).toBe(true);
    }
    for (const screen of ['users', 'roles']) {
      expect(keys.has(`access.${screen}.save`)).toBe(true);
      expect(keys.has(`access.${screen}.edit`)).toBe(true);
    }
    expect(keys.has('access.policy.edit')).toBe(true);
    for (const retired of ['manage', 'move']) {
      expect([...keys].filter((key) => key.endsWith(`.${retired}`))).toEqual([]);
    }
    for (const key of [
      'workforce.employee.save',
      'workforce.employee.edit',
      'workforce.employee-status.edit',
      'workforce.separation.view',
      'workforce.separation.save',
      'workforce.separation.approve',
    ]) {
      expect(keys.has(key)).toBe(true);
    }
    // Org still publishes the shared organisation screens; master-data may hold more.
    for (const key of catalogueKeys(orgSource)) {
      expect(catalogueKeys(masterDataSource)).toContain(key);
    }
    expect(
      webRoutes.find((route) => route.path === 'master-data/organisation')?.corporateOnly,
    ).toBe(true);
    expect(
      webRoutes.find((route) => route.path === 'master-data/organisation/companies/*')
        ?.visibleAssignments,
    ).toEqual(['corporate', 'company']);
    expect(webRoutes.find((route) => route.path === 'administration/users')?.corporateOnly).toBe(
      true,
    );
    expect(webRoutes.find((route) => route.path === 'administration/roles')?.corporateOnly).toBe(
      true,
    );
    expect(webRoutes.find((route) => route.path === 'administration/security')?.corporateOnly).toBe(
      true,
    );
  });

  it('#9 TC4 gives the inbound board, stock explorer, storekeeper home and inspector worklist a subtitle', () => {
    const subtitled = {
      'purchasing/inbound': 'purchasing.subtitle',
      'inventory/stock': 'inventory.subtitle',
      'inventory/home': 'inventory.home.subtitle',
      'quality/worklist': 'quality.subtitle',
    } as const;
    for (const [path, subtitleKey] of Object.entries(subtitled)) {
      const route = webRoutes.find((candidate) => candidate.path === path);
      expect(route?.subtitleKey).toBe(subtitleKey);
      expect(en[subtitleKey]).toMatch(/\S/);
    }
  });
});
