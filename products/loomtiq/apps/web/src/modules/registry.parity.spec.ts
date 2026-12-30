import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { en } from '@loomtiq/ui';
import { navigationFor } from '../shell/navigation';
import type { MenuResponse } from '../session/menu';
import { webRoutes } from './registry';
import { supplierRoutes } from './supplier-routes';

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
const productionSource = readFileSync(
  resolve(here, '../../../../../../core/production/domain/permissions.ts'),
  'utf8',
);
const permissionsSource = [
  masterDataSource,
  orgSource,
  workforceSource,
  readFileSync(resolve(here, '../../../../../../core/access/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/support/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/inventory/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/purchasing/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/quality/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/gate/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/shipping/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/labelling/domain/permissions.ts'), 'utf8'),
  readFileSync(resolve(here, '../../../../../../core/integration/domain/permissions.ts'), 'utf8'),
  productionSource,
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
      'purchasing.expected-receipt.view',
      'gate.visit.view',
      'gate.visit.view',
      'shipping.gate-out.save',
      'purchasing.purchase-order.view',
      'purchasing.purchase-order.view',
      'purchasing.expected-receipt.view',
      'purchasing.expected-receipt.save',
      'purchasing.goods-receipt.view',
      'purchasing.goods-receipt.save',
      'purchasing.expected-receipt.view',
      'purchasing.expected-receipt.view',
      'inventory.put-away.save',
      'quality.request.view',
      'quality.disposition.save',
      'quality.inspection.save',
      'quality.inspection.view',
      'quality.request.view',
      'quality.standard-limit.view',
      'inventory.stock.view',
      'inventory.stock.view',
      'inventory.material-request.view',
      'inventory.stock-count.view',
      'inventory.stock-count.view',
      'inventory.stock.view',
      'inventory.ledger.view',
      'inventory.ledger.view',
      'inventory.place-rule.view',
      'inventory.production.save',
      'shipping.dispatch.view',
      'shipping.dispatch.view',
      'inventory.issue-production.save',
      'inventory.material-request.save',
      'production.recipe.view',
      'production.recipe.view',
      'production.order.view',
      'production.order.view',
      'integration.delivery.view',
      'integration.connection.view',
      'integration.mapping.view',
      'integration.delivery.view',
      'integration.reconciliation.view',
      'master-data.organisation.view',
      'master-data.company.view',
      'master-data.branch.view',
      'master-data.item.view',
      'master-data.item.view',
      'master-data.item.save',
      'workforce.employee.view',
      'access.users.view',
      'access.users.view',
      'access.supplier-users.save',
      'access.roles.view',
      'access.policy.view',
      'master-data.org-unit.view',
      'master-data.cost-centre.view',
      'access.plan.view',
      'labelling.printer.view',
      'labelling.printer.view',
      'gate.dock-door.view',
      'access.devices.view',
      'support.tickets.view',
      'purchasing.supplier-portal.view',
      'purchasing.supplier-portal.view',
      'purchasing.supplier-portal.view',
      'purchasing.supplier-portal.view',
    ]);
    // The portal permission is listed once for each of the four supplier routes.
    for (const route of webRoutes) {
      expect(keys.has(route.permission)).toBe(true);
    }
    expect(
      webRoutes.flatMap((route) => route.alsoNeeds ?? []).filter((key) => !keys.has(key)),
    ).toEqual([]);
    for (const route of webRoutes.filter((item) =>
      [
        'overview/executive',
        'inventory/stock',
        'inventory/stock-health',
        'inventory/home',
        'inventory/put-away',
        'inventory/allocation',
        'inventory/counts',
        'inventory/place-rules',
        'inventory/count/*',
        'inventory/issue/*',
        'inventory/material-requests/new',
        'inventory/finished-goods',
        'shipping/dispatches',
        'shipping/dispatches/*',
        'shipping/gate-out',
        'purchasing/gate',
        'purchasing/gate-passes',
        'purchasing/purchase-orders',
        'purchasing/purchase-orders/*',
        'purchasing/inbound',
        'purchasing/inbound/new',
        'purchasing/supplier-claims',
        'purchasing/receiving/*',
        'purchasing/labels/*',
        'purchasing/gate-pass/*',
        'labelling/printers',
        'labelling/jobs',
        'administration/gate-doors',
        'purchasing/supplier',
        'purchasing/supplier/orders/*',
        'purchasing/supplier/packing-list',
        'purchasing/supplier/gate-pass/*',
        'quality/worklist',
        'quality/requests/*',
        'quality/inspections/*',
        'quality/standards',
        'quality/suppliers',
        'quality/point-limits',
        'connectors/hub',
        'connectors/setup/*',
        'connectors/mapping/*',
        'connectors/runs',
        'connectors/reconciliation',
        'master-data/items',
        'master-data/items/*',
        'master-data/items/import',
        'production/recipes',
        'production/recipes/*',
        'production/orders',
        'production/orders/*',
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
    expect(webRoutes.find((route) => route.path === 'quality/point-limits')?.corporateOnly).toBe(
      true,
    );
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

  it('#2081 TC4 finds the right to approve an inspection, which the decision page asks for, in the catalogue', () => {
    expect(catalogueKeys(permissionsSource)).toContain('quality.inspection.approve');
  });

  it('#1281 TC5 lists the executive page for a holder of any of its five screens and nobody else', () => {
    const linksWith = (menus: MenuResponse['menus']) =>
      navigationFor(
        {
          user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
          activeBranchId: 'branch-a',
          assignment: { level: 'branch', branchId: 'branch-a' },
          branches: ['branch-a'],
          menus,
          accessExpiresAt: null,
        },
        webRoutes,
      ).flatMap((group) => group.links.map((link) => link.key));

    for (const [module, menu] of [
      ['purchasing', 'expected-receipt'],
      ['quality', 'request'],
      ['inventory', 'stock'],
      ['inventory', 'stock-count'],
      ['integration', 'delivery'],
    ] as const) {
      expect(linksWith([{ module, menu, actions: ['view'] }])).toContain('executive');
    }
    expect(linksWith([{ module: 'gate', menu: 'visit', actions: ['view'] }])).not.toContain(
      'executive',
    );
  });

  it('#9 TC4 INV-W1 TC1 the stock explorer and storekeeper home draw their own frame', () => {
    for (const path of ['inventory/stock', 'inventory/home']) {
      const route = webRoutes.find((candidate) => candidate.path === path);
      expect(route?.ownsFrame).toBe(true);
      expect(route?.subtitleKey).toBeUndefined();
    }
  });

  it('INS-U10 TC1 gives the inspector worklist its own frame and no route subtitle', () => {
    const route = webRoutes.find((candidate) => candidate.path === 'quality/worklist');
    expect(route?.ownsFrame).toBe(true);
    expect(route?.subtitleKey).toBeUndefined();
  });

  it('SP-T04 TC1 lists the mockup groups first, with their item names, and no step page', () => {
    const grants = [
      { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
      { module: 'purchasing', menu: 'goods-receipt', actions: ['save'] },
      { module: 'quality', menu: 'request', actions: ['view'] },
      { module: 'quality', menu: 'disposition', actions: ['save'] },
      { module: 'inventory', menu: 'stock', actions: ['view'] },
      { module: 'master-data', menu: 'organisation', actions: ['view'] },
      { module: 'workforce', menu: 'employee', actions: ['view'] },
      { module: 'access', menu: 'users', actions: ['view'] },
      { module: 'support', menu: 'tickets', actions: ['view'] },
    ];
    const menu: MenuResponse = {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      activeBranchId: null,
      assignment: { level: 'corporate' },
      branches: [],
      menus: grants,
      accessExpiresAt: null,
    };
    const groups = navigationFor(menu, webRoutes).map((group) => ({
      group: en[group.labelKey],
      links: group.links.map((link) => en[link.labelKey]),
    }));
    expect(groups.slice(0, 4)).toEqual([
      { group: 'Overview', links: ['Executive MIS'] },
      { group: 'Warehouse · GRN', links: ['Inbound control tower'] },
      { group: 'Inspection', links: ['Worklist', 'Supplier quality'] },
      { group: 'Inventory', links: ['Storekeeper home', 'Stock explorer', 'Stock health'] },
    ]);
    expect(groups.slice(4).map((item) => item.group)).toEqual([
      'Master data',
      'Workforce',
      'Administration',
      'Helpdesk',
    ]);
    const names = groups.flatMap((item) => item.links);
    expect(names).not.toContain('Receiving');
    expect(names).not.toContain('Result & disposition');
  });

  it('SP-T04 TC2 gives every menu link and group a catalogue word', () => {
    for (const route of webRoutes.filter((item) => item.nav)) {
      expect(en[route.title.screenKey]).toMatch(/\S/);
      expect(en[route.title.moduleKey]).toMatch(/\S/);
    }
  });

  it('SP-T04 the receiving, labels, purchase-order detail and decision pages have no menu link and name their parent', () => {
    const steps = webRoutes.filter(
      (item) =>
        item.path === 'purchasing/purchase-orders/*' ||
        item.path === 'purchasing/receiving/*' ||
        item.path === 'purchasing/labels/*' ||
        item.path === 'purchasing/gate-pass/*' ||
        item.path === 'quality/requests/*' ||
        item.path === 'quality/inspections/*',
    );
    expect(steps.map((item) => [item.nav, item.parent])).toEqual([
      [undefined, 'purchasing/purchase-orders'],
      [undefined, 'purchasing/inbound'],
      [undefined, 'purchasing/inbound'],
      [undefined, 'purchasing/inbound'],
      [undefined, 'quality/worklist'],
      [undefined, 'quality/worklist'],
    ]);
  });

  it('#295 TC1 registers purchase-orders and purchase-orders/* behind purchasing.purchase-order.view', () => {
    const list = webRoutes.find((item) => item.path === 'purchasing/purchase-orders');
    const detail = webRoutes.find((item) => item.path === 'purchasing/purchase-orders/*');
    expect(list?.permission).toBe('purchasing.purchase-order.view');
    expect(list?.nav).toEqual({ group: 'purchasing', link: 'purchase-orders' });
    expect(detail?.permission).toBe('purchasing.purchase-order.view');
    expect(detail?.href).toBe('purchasing/purchase-orders');
    expect(detail?.parent).toBe('purchasing/purchase-orders');
    expect(detail?.nav).toBeUndefined();
    expect(detail?.ownsFrame).toBe(true);
  });

  it('#656 TC8 registers the security settings route as a page that draws its own frame', () => {
    const route = webRoutes.find((item) => item.path === 'administration/security');
    expect(route?.permission).toBe('access.policy.view');
    expect(route?.ownsFrame).toBe(true);
  });

  it('#74 TC3 registers the labels route for expected-receipt view; print hides the shell via .lq-label-sheet', () => {
    const route = webRoutes.find((item) => item.path === 'purchasing/labels/*');
    expect(route?.permission).toBe('purchasing.expected-receipt.view');
    expect(route?.href).toBe('purchasing/labels');
    expect(route?.ownsFrame).toBe(true);
    expect(route?.nav).toBeUndefined();
    // Manual print check (same as #73 TC3): the @media print rules hide
    // everything beside .lq-label-sheet, so only the label sheet prints.
  });

  it('RCV-T20 TC4 registers the gate pass route as a print route that owns its frame', () => {
    const route = webRoutes.find((item) => item.path === 'purchasing/gate-pass/*');
    expect(route?.permission).toBe('purchasing.expected-receipt.view');
    expect(route?.href).toBe('purchasing/gate-pass');
    expect(route?.parent).toBe('purchasing/inbound');
    expect(route?.ownsFrame).toBe(true);
    expect(route?.nav).toBeUndefined();
  });

  it('FGD-T15 TC1 registers the dispatch print route as a route that owns its frame, under the board', () => {
    const route = webRoutes.find((item) => item.path === 'shipping/dispatches/*');
    expect(route?.permission).toBe('shipping.dispatch.view');
    expect(route?.href).toBe('shipping/dispatches');
    expect(route?.parent).toBe('shipping/dispatches');
    expect(route?.ownsFrame).toBe(true);
    expect(route?.nav).toBeUndefined();
  });

  it('CNT-T12 TC3 registers stock counts list and detail; detail owns its frame', () => {
    const list = webRoutes.find((item) => item.path === 'inventory/counts');
    const detail = webRoutes.find((item) => item.path === 'inventory/count/*');
    expect(list?.permission).toBe('inventory.stock-count.view');
    expect(list?.nav).toEqual({ group: 'inventory', link: 'counts' });
    expect(detail?.permission).toBe('inventory.stock-count.view');
    expect(detail?.href).toBe('inventory/count');
    expect(detail?.parent).toBe('inventory/counts');
    expect(detail?.nav).toBeUndefined();
    expect(detail?.ownsFrame).toBe(true);
  });

  it('INV-MV07 TC2 registers the movements list and detail; both own their frame', () => {
    const list = webRoutes.find((item) => item.path === 'inventory/movements');
    const detail = webRoutes.find((item) => item.path === 'inventory/movement/*');
    expect(list?.permission).toBe('inventory.ledger.view');
    expect(list?.nav).toEqual({ group: 'inventory', link: 'movements' });
    expect(list?.ownsFrame).toBe(true);
    expect(detail?.permission).toBe('inventory.ledger.view');
    expect(detail?.href).toBe('inventory/movement');
    expect(detail?.parent).toBe('inventory/movements');
    expect(detail?.nav).toBeUndefined();
    expect(detail?.ownsFrame).toBe(true);
  });

  it('#924 TC1 registers the printer setup and the print log under Administration, behind labelling.printer.view', () => {
    const routes = webRoutes.filter((item) => item.path.startsWith('labelling/'));
    expect(
      routes.map((route) => [route.path, route.permission, route.nav, route.ownsFrame]),
    ).toEqual([
      [
        'labelling/printers',
        'labelling.printer.view',
        { group: 'administration', link: 'printers' },
        true,
      ],
      [
        'labelling/jobs',
        'labelling.printer.view',
        { group: 'administration', link: 'print-log' },
        true,
      ],
    ]);
  });

  it('#924 TC2 shows the printer setup and the print log in the menu of a person who may view printers', () => {
    const menu: MenuResponse = {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      activeBranchId: null,
      assignment: { level: 'corporate' },
      branches: [],
      menus: [{ module: 'labelling', menu: 'printer', actions: ['view'] }],
      accessExpiresAt: null,
    };
    const groups = navigationFor(menu, webRoutes).map((group) => ({
      group: en[group.labelKey],
      links: group.links.map((link) => en[link.labelKey]),
    }));
    expect(groups).toEqual([{ group: 'Administration', links: ['Printers', 'Print log'] }]);
  });

  it('#507 TC1 the five connector pages draw their own frame; setup and mapping sit under the hub', () => {
    const routes = webRoutes.filter((route) => route.path.startsWith('connectors/'));
    expect(routes.map((route) => [route.path, route.nav?.link, route.parent, route.href])).toEqual([
      ['connectors/hub', 'hub', undefined, undefined],
      ['connectors/setup/*', undefined, 'connectors/hub', 'connectors/setup'],
      ['connectors/mapping/*', undefined, 'connectors/hub', 'connectors/mapping'],
      ['connectors/runs', 'runs', undefined, undefined],
      ['connectors/reconciliation', 'reconciliation', undefined, undefined],
    ]);
    expect(routes.every((route) => route.ownsFrame)).toBe(true);
  });

  it('#1524 TC1 registers the recipes and the orders behind their view permission', () => {
    const routes = webRoutes.filter((route) => route.path.startsWith('production/'));
    expect(routes.map((route) => [route.path, route.permission, route.nav?.link])).toEqual([
      ['production/recipes', 'production.recipe.view', 'recipes'],
      ['production/recipes/*', 'production.recipe.view', undefined],
      ['production/orders', 'production.order.view', 'orders'],
      ['production/orders/*', 'production.order.view', undefined],
    ]);
    expect(routes.every((route) => route.ownsFrame)).toBe(true);
  });

  it.each([
    {
      behaviour: '#1524 TC2 shows Production with both links',
      screens: ['recipe', 'order'],
      action: 'view',
      expected: [{ group: 'Production', links: ['Recipes', 'Production orders'] }],
    },
    {
      behaviour: '#1524 TC2 shows only the link of the screen a person may view',
      screens: ['order'],
      action: 'view',
      expected: [{ group: 'Production', links: ['Production orders'] }],
    },
    {
      behaviour: '#1524 TC2 hides a screen from a person who may not view it',
      screens: ['order'],
      action: 'edit',
      expected: [],
    },
    {
      // Without the plan feature the server answers with no permission of the module.
      behaviour: '#1524 TC4 hides the group when the plan lacks the module',
      screens: [],
      action: 'view',
      expected: [],
    },
  ])('$behaviour', ({ screens, action, expected }) => {
    const menu: MenuResponse = {
      user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
      activeBranchId: 'branch-a',
      assignment: { level: 'branch', branchId: 'branch-a' },
      branches: ['branch-a'],
      menus: [
        { module: 'inventory', menu: 'stock', actions: ['view'] },
        ...screens.map((screen) => ({ module: 'production', menu: screen, actions: [action] })),
      ],
      accessExpiresAt: null,
    };
    const groups = navigationFor(menu, webRoutes)
      .filter(({ key }) => key === 'production')
      .map((group) => ({
        group: en[group.labelKey],
        links: group.links.map((link) => en[link.labelKey]),
      }));
    expect(groups).toEqual(expected);
  });

  it('#1524 TC3 finds every permission of the production routes in the production catalogue', () => {
    const published = catalogueKeys(productionSource);
    const named = webRoutes
      .filter((route) => route.path.startsWith('production/'))
      .flatMap((route) => [route.permission, ...(route.alsoNeeds ?? [])]);
    expect(named.filter((key) => !published.includes(key))).toEqual([]);
  });

  it('SUP-W03 TC3 lists the four supplier routes, the order and the gate pass owning their frame', () => {
    expect(
      supplierRoutes.map((route) => [route.path, route.ownsFrame === true, route.parent ?? null]),
    ).toEqual([
      ['purchasing/supplier', false, null],
      ['purchasing/supplier/orders/*', true, 'purchasing/supplier'],
      ['purchasing/supplier/packing-list', false, 'purchasing/supplier'],
      ['purchasing/supplier/gate-pass/*', true, 'purchasing/supplier'],
    ]);
    expect(webRoutes.slice(-supplierRoutes.length)).toEqual(supplierRoutes);
  });
});
