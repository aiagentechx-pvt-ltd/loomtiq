import { fileURLToPath } from 'node:url';

function source(path: string): string {
  return fileURLToPath(new URL(path, import.meta.url));
}

/** Vite does not read tsconfig paths. These match tsconfig.base.json, except for the message catalogue. */
export const webAliases = [
  {
    find: /^@loomtiq\/ui\/shell$/,
    replacement: source('../../../../platform/ui/src/shell/entry.ts'),
  },
  {
    find: /^@loomtiq\/ui\/layout-screen$/,
    replacement: source('../../../../platform/ui/src/shell/layout/screen/entry.ts'),
  },
  {
    find: /^@loomtiq\/ui\/grid$/,
    replacement: source('../../../../platform/ui/src/grid/index.ts'),
  },
  {
    find: /^@loomtiq\/ui\/form$/,
    replacement: source('../../../../platform/ui/src/form/entry.ts'),
  },
  {
    find: /^@loomtiq\/ui$/,
    replacement: source('../../../../platform/ui/src/index.ts'),
  },
  {
    find: /^@loomtiq\/org\/ui$/,
    replacement: source('../../../../core/org/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/master-data\/ui$/,
    replacement: source('../../../../core/master-data/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/workforce\/ui$/,
    replacement: source('../../../../core/workforce/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/access\/ui$/,
    replacement: source('../../../../core/access/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/inventory\/ui$/,
    replacement: source('../../../../core/inventory/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/purchasing\/ui$/,
    replacement: source('../../../../core/purchasing/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/quality\/ui$/,
    replacement: source('../../../../core/quality/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/labelling\/ui$/,
    replacement: source('../../../../core/labelling/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/gate\/ui$/,
    replacement: source('../../../../core/gate/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/shipping\/ui$/,
    replacement: source('../../../../core/shipping/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/production\/ui$/,
    replacement: source('../../../../core/production/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/integration\/ui$/,
    replacement: source('../../../../core/integration/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/fabric-inspection\/ui$/,
    replacement: source('../../modules/fabric-inspection/ui/index.ts'),
  },
  {
    find: /^@loomtiq\/contracts$/,
    replacement: source('../../../../core/contracts/src/index.ts'),
  },
  {
    find: /^@loomtiq\/csv$/,
    replacement: source('../../../../platform/csv/src/index.ts'),
  },
  {
    find: /^@loomtiq\/decimal$/,
    replacement: source('../../../../platform/decimal/src/index.ts'),
  },
  {
    find: /^@loomtiq\/money$/,
    replacement: source('../../../../platform/money/src/index.ts'),
  },
  {
    find: /^@loomtiq\/quantity$/,
    replacement: source('../../../../platform/quantity/src/index.ts'),
  },
  {
    // The web app is in English. The full entry would load the field app's languages before sign-in.
    find: /^@loomtiq\/i18n$/,
    replacement: source('../../../../platform/i18n/src/english.ts'),
  },
  {
    find: /^@loomtiq\/tokens$/,
    replacement: source('../../../../platform/tokens/src/index.ts'),
  },
  {
    find: /^@loomtiq\/write\/envelope$/,
    replacement: source('../../../../platform/write/src/envelope.ts'),
  },
];

export const testAliases = [
  ...webAliases,
  {
    find: /^@loomtiq\/master-data$/,
    replacement: source('../../../../core/master-data/index.ts'),
  },
  {
    find: /^@loomtiq\/auth$/,
    replacement: source('../../../../platform/auth/src/index.ts'),
  },
];
