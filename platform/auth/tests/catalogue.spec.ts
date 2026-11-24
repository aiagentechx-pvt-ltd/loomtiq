import { PermissionCatalogue, permissionKey } from '../src/catalogue';

const view = {
  module: 'master-data',
  menu: 'organisation',
  action: 'view',
  label: 'View organisation',
} as const;

describe('permission catalogue', () => {
  it('registers menu actions and groups the granted ones', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register([
      view,
      {
        module: 'master-data',
        menu: 'organisation',
        action: 'save',
        label: 'Create organisation',
      },
      { module: 'access', menu: 'users', action: 'view', label: 'View users' },
    ]);
    expect(permissionKey(view)).toBe('master-data.organisation.view');
    expect(catalogue.has('master-data.organisation.view')).toBe(true);
    expect(
      catalogue.menus(
        new Set(['master-data.organisation.view', 'access.users.view', 'missing.key']),
      ),
    ).toEqual([
      { module: 'access', menu: 'users', group: 'setup', actions: ['view'] },
      { module: 'master-data', menu: 'organisation', group: 'setup', actions: ['view'] },
    ]);
  });

  it('rejects a second definition of the same key', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register([view]);
    expect(() => catalogue.register([{ ...view, label: 'Other' }])).toThrow(/already registered/);
  });

  it('accepts the same definition twice', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register([view]);
    expect(() => catalogue.register([view])).not.toThrow();
    expect(catalogue.list()).toHaveLength(1);
  });

  it('rejects a name that is not kebab-case', () => {
    const catalogue = new PermissionCatalogue();
    expect(() =>
      catalogue.register([
        { module: 'Master', menu: 'organisation', action: 'view', label: 'View' },
      ]),
    ).toThrow(/kebab-case/);
  });

  describe('actions', () => {
    it.each(['save', 'view', 'edit', 'cancel', 'approve', 'print', 'export'])(
      'accepts %s',
      (action) => {
        const catalogue = new PermissionCatalogue();
        expect(() =>
          catalogue.register([{ module: 'sales', menu: 'order', action, label: action }]),
        ).not.toThrow();
      },
    );

    it.each(['manage', 'move', 'create', 'delete'])('rejects %s', (action) => {
      const catalogue = new PermissionCatalogue();
      expect(() =>
        catalogue.register([{ module: 'sales', menu: 'order', action, label: action }]),
      ).toThrow(/unknown action/);
    });
  });

  describe('groups', () => {
    it('defaults to setup and fills the labels from the ids', () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register([
        { module: 'master-data', menu: 'cost-centre', action: 'view', label: 'V' },
      ]);
      expect(catalogue.list()[0]).toMatchObject({
        group: 'setup',
        menuLabel: 'Cost centre',
        moduleLabel: 'Master data',
      });
    });

    it('keeps explicit labels', () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register([
        {
          module: 'workforce',
          menu: 'employee',
          action: 'view',
          label: 'View employees',
          group: 'master',
          menuLabel: 'Employees',
          moduleLabel: 'People',
        },
      ]);
      expect(catalogue.list()[0]).toMatchObject({
        group: 'master',
        menuLabel: 'Employees',
        moduleLabel: 'People',
      });
    });

    it('lets a report screen view, print, and export only', () => {
      const catalogue = new PermissionCatalogue();
      expect(() =>
        catalogue.register(
          ['view', 'print', 'export'].map((action) => ({
            module: 'sales',
            menu: 'daily',
            action,
            label: action,
            group: 'report' as const,
          })),
        ),
      ).not.toThrow();
      for (const action of ['save', 'edit', 'cancel', 'approve']) {
        expect(() =>
          catalogue.register([
            {
              module: 'sales',
              menu: 'daily',
              action,
              label: action,
              group: 'report' as const,
            },
          ]),
        ).toThrow(/report group/);
      }
    });

    it('lets a transaction screen use all seven actions', () => {
      const catalogue = new PermissionCatalogue();
      expect(() =>
        catalogue.register(
          ['save', 'view', 'edit', 'cancel', 'approve', 'print', 'export'].map((action) => ({
            module: 'sales',
            menu: 'order',
            action,
            label: action,
            group: 'transaction' as const,
          })),
        ),
      ).not.toThrow();
    });

    it('rejects an unknown group', () => {
      const catalogue = new PermissionCatalogue();
      expect(() =>
        catalogue.register([{ ...view, group: 'other' as unknown as 'master' }]),
      ).toThrow(/unknown group/);
    });

    it('rejects two groups on one screen', () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register([{ ...view, group: 'master' }]);
      expect(() =>
        catalogue.register([{ ...view, action: 'save', label: 'Save', group: 'transaction' }]),
      ).toThrow(/cannot be in transaction/);
    });

    it('exposes the group on the menu', () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register([
        { ...view, group: 'master' },
        { module: 'sales', menu: 'daily', action: 'view', label: 'V', group: 'report' },
      ]);
      expect(
        catalogue.menus(new Set(['master-data.organisation.view', 'sales.daily.view'])),
      ).toEqual([
        { module: 'master-data', menu: 'organisation', group: 'master', actions: ['view'] },
        { module: 'sales', menu: 'daily', group: 'report', actions: ['view'] },
      ]);
    });
  });

  describe('menu visibility', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register([
      { module: 'sales', menu: 'order', action: 'view', label: 'V', group: 'transaction' },
      { module: 'sales', menu: 'order', action: 'approve', label: 'A', group: 'transaction' },
      { module: 'sales', menu: 'daily', action: 'export', label: 'E', group: 'report' },
      { module: 'sales', menu: 'daily', action: 'view', label: 'V', group: 'report' },
      { module: 'workforce', menu: 'employee', action: 'view', label: 'V', group: 'master' },
    ]);

    it('shows a screen when any single action is held', () => {
      expect(catalogue.menus(new Set(['sales.order.approve']))).toEqual([
        { module: 'sales', menu: 'order', group: 'transaction', actions: ['approve'] },
      ]);
      expect(catalogue.menus(new Set(['sales.daily.export']))).toEqual([
        { module: 'sales', menu: 'daily', group: 'report', actions: ['export'] },
      ]);
    });

    it('shows a module when any screen is held, and no other module', () => {
      const menus = catalogue.menus(new Set(['sales.order.view']));
      expect(new Set(menus.map((item) => item.module))).toEqual(new Set(['sales']));
      expect(menus.map((item) => item.menu)).toEqual(['order']);
    });

    it('hides a screen with no action ticked', () => {
      expect(catalogue.menus(new Set())).toEqual([]);
    });
  });

  describe('internal keys', () => {
    const sync = {
      module: 'workforce',
      menu: 'employee-sync',
      action: 'save',
      label: 'Apply employee events',
      internal: true,
    } as const;

    it('stays checkable but is never grantable or shown in a menu', () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register([view, sync]);
      expect(catalogue.has('workforce.employee-sync.save')).toBe(true);
      expect(catalogue.isInternal('workforce.employee-sync.save')).toBe(true);
      expect(catalogue.isInternal('master-data.organisation.view')).toBe(false);
      expect(catalogue.grantable().map((item) => permissionKey(item))).toEqual([
        'master-data.organisation.view',
      ]);
      expect(catalogue.list()).toHaveLength(2);
      expect(
        catalogue.menus(new Set(['workforce.employee-sync.save', 'master-data.organisation.view'])),
      ).toEqual([
        { module: 'master-data', menu: 'organisation', group: 'setup', actions: ['view'] },
      ]);
    });

    it('rejects the same key registered once as internal and once not', () => {
      const catalogue = new PermissionCatalogue();
      catalogue.register([sync]);
      expect(() => catalogue.register([{ ...sync, internal: false }])).toThrow(
        /already registered/,
      );
    });
  });
});
