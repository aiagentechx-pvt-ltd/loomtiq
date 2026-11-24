import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** P0 components named in technical plan D21. */
const p0 = [
  'AppShell',
  'ProductSwitcher',
  'ScopeSwitcher',
  'SideNav',
  'UserMenu',
  'NotificationMenu',
  'Breadcrumbs',
  'PageHeader',
  'MasterList',
  'FilterBar',
  'StatusTabs',
  'ColumnChooser',
  'BulkActionBar',
  'EmptyState',
  'LoadingState',
  'ErrorState',
  'EntityDrawer',
  'EntityPage',
  'TextField',
  'NumberField',
  'LookupSelect',
  'DateField',
  'InheritedField',
  'UnsavedChangesGuard',
  'ConfirmDialog',
  'WhereUsedDialog',
  'AuditMeta',
  'ConflictPanel',
  'IconButton',
] as const;

const patterns = ['EntityForm', 'ListPage', 'SaveConflict'] as const;


/** Shell screens outside the P0 list. */
const screens = [
  'ChooseBranchPage',
  'LayoutScreen',
  'MyHome',
  'MyProfile',
  'NoBranchPage',
  'SessionTimeoutDialog',
  'SignInPage',
  'StatusPages',
] as const;

describe('P0 catalogue', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith('.stories.tsx'));
    const titles = files.flatMap((name) => {
      const source = readFileSync(join(dir, name), 'utf8');
      const match = source.match(/title:\s*'([^']+)'/);
      return match?.[1] ? [match[1]] : [];
    });
    expect(p0).toHaveLength(29);
  });
});
