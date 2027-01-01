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

const patterns = ['EntityForm', 'FloorDensity', 'ListPage', 'SaveConflict'] as const;

/** Kit controls with their own looks (gradient/AI Button stories stay out: branding). */
const controls = [
  'Button',
  'KpiTile',
  'FactList',
  'StackedMeter',
  'LengthStrip',
  'TileMap',
  'BarList',
  'TrendChart',
  'ChartLegend',
  'SwitchField',
  'ScanField',
  'ScanResult',
  'PhotoCapture',
  'ActivityList',
  'Checklist',
  'DisabledReason',
  'ActionBar',
  'RecordHistory',
  'StatusRows',
  'ApprovalTrail',
  'MasterDetail',
  'PlanTableCard',
  'LineItems',
  'DataGrid',
  'ChoiceTiles',
  'RecordCard',
  'Board',
  'ReportFilters',
  'ReviewDialog',
  'FormDialog',
  'Steps',
  'ProcessLane',
  'StepDots',
  'StatusChip',
  'ToneChip',
  'DirectionChip',
  'ScriptFonts',
  'SectionCard',
  'InlineAlert',
  'HeldCommandNotice',
  'ChipTabs',
  'MultiLookupSelect',
  'PageFrame',
  'Tabs',
] as const;

/** Shell screens outside the P0 list. */
const screens = [
  'ChooseBranchPage',
  'ConnectionState',
  'LayoutScreen',
  'MyHome',
  'MyProfile',
  'NavCount',
  'NoBranchPage',
  'SessionTimeoutDialog',
  'SignInPage',
  'StatusPages',
] as const;

describe('P0 catalogue', () => {
  it('documents the 29 P0 components, the screen patterns and the shell screens', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(dir).filter((name) => name.endsWith('.stories.tsx'));
    const titles = files.flatMap((name) => {
      const source = readFileSync(join(dir, name), 'utf8');
      const match = source.match(/title:\s*'([^']+)'/);
      return match?.[1] ? [match[1]] : [];
    });
    expect(titles.sort()).toEqual([...p0, ...patterns, ...controls, ...screens].sort());
    expect(p0).toHaveLength(29);
  });
});
