import nx from '@nx/eslint-plugin';
import prettier from 'eslint-config-prettier';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import security from 'eslint-plugin-security';
import reactHooks from 'eslint-plugin-react-hooks';
import sonarjs from 'eslint-plugin-sonarjs';
import tseslint from 'typescript-eslint';
import noAntdStyling from './tools/workspace-plugin/src/rules/no-antd-styling.mjs';
import noRawSql from './tools/workspace-plugin/src/rules/no-raw-sql.mjs';
import {
  coreImportRegex,
  designerImportPatterns,
  formImportRegex,
  gridImportRegex,
} from './platform/schema/scripts/import-policy.mjs';

// R6: at most 3 parameters; constructors exempt (NestJS DI).
// @typescript-eslint/max-params has no constructor exemption (typescript-eslint#7934),
// so we use no-restricted-syntax selectors instead of that rule or core max-params.
const maxParamsRestricted = [
  {
    selector: 'FunctionDeclaration[params.length>3]',
    message: 'At most 3 parameters (R6). Pass a named options object; constructors are exempt.',
  },
  {
    selector: 'ArrowFunctionExpression[params.length>3]',
    message: 'At most 3 parameters (R6). Pass a named options object; constructors are exempt.',
  },
  {
    selector: 'MethodDefinition[kind=/^(method|get|set)$/] > FunctionExpression[params.length>3]',
    message: 'At most 3 parameters (R6). Pass a named options object; constructors are exempt.',
  },
  {
    selector: 'FunctionExpression[params.length>3]:not(MethodDefinition > FunctionExpression)',
    message: 'At most 3 parameters (R6). Pass a named options object; constructors are exempt.',
  },
];

const domainClockRestricted = [
  {
    selector: "NewExpression[callee.name='Date']",
    message: 'Use the injected Clock.',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'Use the injected Clock.',
  },
];

// A module is imported only through its public index.ts.
const publicEntryOnly = {
  group: [
    '@loomtiq/*/*',
    '!@loomtiq/ui/form',
    '!@loomtiq/ui/grid',
    '!@loomtiq/ui/shell',
    '!@loomtiq/ui/layout-screen',
    '!@loomtiq/write/envelope',
    '!@loomtiq/mobile-kit/device',
    '!@loomtiq/entitlements/testing',
    '!@loomtiq/money/columns',
    '!@loomtiq/quantity/columns',
    '!@loomtiq/schema-core/format-reference',
    '!@loomtiq/schema-core/tokens.css',
    '!@loomtiq/schema-grid/grid.css',
    '!@loomtiq/schema-form/form.css',
    '!@loomtiq/schema-designer/embed',
    '!@loomtiq/schema-designer/form',
    '!@loomtiq/schema-designer/grid',
    '!@loomtiq/schema-designer/style.css',
    '!@loomtiq/org/ui',
    '!@loomtiq/master-data/ui',
    '!@loomtiq/access/ui',
    '!@loomtiq/workforce/ui',
    '!@loomtiq/inventory/ui',
    '!@loomtiq/purchasing/ui',
    '!@loomtiq/quality/ui',
    '!@loomtiq/labelling/ui',
    '!@loomtiq/fabric-inspection/ui',
    '!@loomtiq/gate/ui',
    '!@loomtiq/integration/ui',
    '!@loomtiq/shipping/ui',
    '!@loomtiq/production/ui',
  ],
  message:
    'Import a module only through its public index.ts. @loomtiq/ui/form, @loomtiq/ui/grid, @loomtiq/ui/shell, @loomtiq/ui/layout-screen, @loomtiq/write/envelope, @loomtiq/mobile-kit/device, @loomtiq/money/columns, @loomtiq/quantity/columns, the @loomtiq/schema-* entries listed in this file, @loomtiq/org/ui, @loomtiq/inventory/ui, @loomtiq/purchasing/ui, @loomtiq/quality/ui, @loomtiq/labelling/ui, @loomtiq/fabric-inspection/ui, @loomtiq/gate/ui, @loomtiq/integration/ui, @loomtiq/shipping/ui, @loomtiq/production/ui, and @loomtiq/access/ui are public entries, not deep imports.',
};

// A project's runtime tag describes its main entry (technical plan D24). Two public subpath
// entries run elsewhere than their project:
// - @loomtiq/money/columns and @loomtiq/quantity/columns build database columns and are
//   server-only, inside the universal platform-money and platform-quantity. Universal and web
//   code may not import them, and the main entries may not use them.
// - @loomtiq/write/envelope is universal (zod only), inside the server platform-write. It is
//   allowed from every runtime, and lint keeps the file to zod imports.
const serverOnlyEntries = {
  group: ['@loomtiq/money/columns', '@loomtiq/quantity/columns'],
  message:
    'The /columns entries are server-only. Universal and web code import @loomtiq/money or @loomtiq/quantity.',
};
const universalEntries = ['@loomtiq/write/envelope'];

// Workflows go through @loomtiq/jobs, so the workflow library can be replaced in one place.
const jobsWrapperOnly = {
  group: ['@dbos-inc/*'],
  message: 'Use @loomtiq/jobs. Only platform/jobs may import the workflow library.',
};

// Test-only entries. Their own rule id, so the per-folder no-restricted-imports lists below
// cannot drop it; the test-file block at the end switches it off.
const testOnlyEntries = [
  {
    name: '@loomtiq/entitlements/testing',
    message: 'setEntitlementForTest skips permission checks and audit. Import it only from tests.',
  },
];

// Ant Design stays behind @loomtiq/ui (technical plan D21), so the component library can be
// replaced in one place. Only platform/ui and platform/schema import it.
const antdThroughUiOnly = {
  group: ['antd', 'antd/*', '@ant-design/*'],
  message:
    'Import components from @loomtiq/ui. Only platform/ui and platform/schema may import antd.',
};

// The schema packages never inject HTML and never load code at run time.
const htmlInjection = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'Render text. HTML injection is forbidden in the schema packages.',
  },
  {
    selector: "Literal[value='dangerouslySetInnerHTML']",
    message: 'Render text. HTML injection is forbidden in the schema packages.',
  },
  {
    selector: "Identifier[name='dangerouslySetInnerHTML']",
    message: 'Render text. HTML injection is forbidden in the schema packages.',
  },
];

const noDynamicImport = [
  { selector: 'ImportExpression', message: 'Dynamic import() is not allowed.' },
  { selector: "CallExpression[callee.name='require']", message: 'require() is not allowed.' },
];

const schemaSourceRules = (importPatterns) => ({
  'no-restricted-imports': [
    'error',
    { patterns: [publicEntryOnly, jobsWrapperOnly, ...importPatterns] },
  ],
  'no-restricted-syntax': ['error', ...htmlInjection, ...noDynamicImport, ...maxParamsRestricted],
});

const coreImportMessage =
  'Core may import only ajv, ajv-formats, zod, @loomtiq/money, and relative modules inside this package.';
const gridImportMessage =
  'Grid may import only react, react-dom, antd, dayjs, @tanstack/react-table, @tanstack/react-virtual, @loomtiq/decimal, @loomtiq/money, @loomtiq/schema-core, and relative modules inside this package.';
const formImportMessage =
  'Form may import only react, react-dom, react-hook-form, antd, dayjs, @tanstack/react-virtual, @loomtiq/decimal, @loomtiq/money, the package roots @loomtiq/schema-core and @loomtiq/schema-grid, and relative modules inside this package.';

// Shared by the root block and the schema test block.
const moduleBoundaries = (allow) => [
  'error',
  {
    enforceBuildableLibDependency: false,
    // IAM is an application. The api calls createLogin in-process;
    // there is no provisioning HTTP API. Other projects stay on the port.
    allow: ['@loomtiq/iam', ...universalEntries, ...allow],
    depConstraints: [
      // Tiers (ADR-0002): platform imports only platform; core imports platform and core;
      // the product imports platform, core and itself.
      {
        sourceTag: 'tier:platform',
        onlyDependOnLibsWithTags: ['tier:platform'],
      },
      {
        sourceTag: 'tier:core',
        onlyDependOnLibsWithTags: ['tier:platform', 'tier:core'],
      },
      {
        sourceTag: 'product:loomtiq',
        onlyDependOnLibsWithTags: ['product:loomtiq', 'tier:core', 'tier:platform', 'tier:pack'],
      },
      // A pack is data (ADR-0024): it depends on nothing.
      {
        sourceTag: 'tier:pack',
        onlyDependOnLibsWithTags: [],
      },
      // Runtime tags (technical plan D24). Every project has exactly one, so server or browser
      // code can never reach a build for another runtime.
      {
        sourceTag: 'runtime:universal',
        onlyDependOnLibsWithTags: ['runtime:universal'],
      },
      {
        sourceTag: 'runtime:web',
        onlyDependOnLibsWithTags: ['runtime:web', 'runtime:universal'],
      },
      {
        sourceTag: 'runtime:server',
        onlyDependOnLibsWithTags: ['runtime:server', 'runtime:universal'],
      },
      {
        sourceTag: 'runtime:mobile',
        onlyDependOnLibsWithTags: ['runtime:mobile', 'runtime:universal'],
      },
    ],
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/storybook-static/**',
      '**/coverage/**',
      '**/.nx/**',
      '**/node_modules/**',
      'design/**',
      '**/*.sample.ts',
    ],
  },
  ...tseslint.configs.strict,
  {
    files: ['**/*.ts', '**/*.tsx'],
    plugins: {
      '@nx': nx,
      sonarjs,
      loomtiq: {
        rules: {
          'no-antd-styling': noAntdStyling,
          'no-raw-sql': noRawSql,
        },
      },
    },
    rules: {
      '@nx/enforce-module-boundaries': moduleBoundaries([]),
      'loomtiq/no-antd-styling': 'error',
      'loomtiq/no-raw-sql': 'error',
      '@typescript-eslint/no-restricted-imports': ['error', { paths: testOnlyEntries }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [publicEntryOnly, jobsWrapperOnly, antdThroughUiOnly],
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-extraneous-class': [
        'error',
        {
          allowWithDecorator: true,
        },
      ],
      // Readability guide R3–R7, R13–R14 (machine-checked). R14 any / non-null
      // assertion already come from typescript-eslint `strict` above.
      'id-denylist': ['error', 'data', 'tmp', 'obj', 'val'],
      'max-depth': ['error', 3],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'sonarjs/cognitive-complexity': ['error', 15],
      'no-nested-ternary': 'error',
      'no-console': 'error',
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
      'no-restricted-syntax': ['error', ...maxParamsRestricted],
    },
  },
  {
    // Security rules that have no finding in the repository today. Rules that do have findings
    // wait until they are fixed: the other eslint-plugin-security rules, and no-unsanitized/method
    // (document.write in platform/iam/src/sign-in-page.a11y.spec.ts).
    files: ['**/*.ts', '**/*.tsx'],
    plugins: { security, 'no-unsanitized': noUnsanitized },
    rules: {
      'security/detect-eval-with-expression': 'error',
      'security/detect-non-literal-require': 'error',
      'security/detect-child-process': 'error',
      'security/detect-buffer-noassert': 'error',
      'security/detect-new-buffer': 'error',
      'security/detect-pseudoRandomBytes': 'error',
      'security/detect-disable-mustache-escape': 'error',
      'security/detect-bidi-characters': 'error',
      'security/detect-no-csrf-before-method-override': 'error',
      'no-unsanitized/property': 'error',
    },
  },
  {
    // Hooks run only in the web libraries and screens.
    files: [
      'products/loomtiq/apps/web/**/*.ts',
      'products/loomtiq/apps/web/**/*.tsx',
      'core/*/ui/**/*.ts',
      'core/*/ui/**/*.tsx',
      'products/loomtiq/modules/*/ui/**/*.ts',
      'products/loomtiq/modules/*/ui/**/*.tsx',
      'platform/ui/src/**/*.ts',
      'platform/ui/src/**/*.tsx',
    ],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // R15 / engineering standards §3: domain code never builds dates or parses floats.
    files: ['**/domain/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...maxParamsRestricted, ...domainClockRestricted],
      'no-restricted-globals': [
        'error',
        { name: 'parseFloat', message: 'Use Decimal or Quantity.' },
      ],
    },
  },
  {
    // Universal and web projects whose files have no stricter import list of their own.
    files: [
      'core/contracts/**/*.ts',
      'platform/csv/**/*.ts',
      'platform/decimal/**/*.ts',
      'platform/i18n/**/*.ts',
      'platform/tokens/**/*.ts',
      'platform/money/**/*.ts',
      'platform/quantity/**/*.ts',
      'products/loomtiq/apps/web/**/*.ts',
      'products/loomtiq/apps/web/**/*.tsx',
      'core/*/ui/**/*.ts',
      'core/*/ui/**/*.tsx',
      'products/loomtiq/modules/*/ui/**/*.ts',
      'products/loomtiq/modules/*/ui/**/*.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [publicEntryOnly, jobsWrapperOnly, serverOnlyEntries, antdThroughUiOnly] },
      ],
    },
  },
  {
    // The web libraries that wrap Ant Design.
    files: [
      'platform/ui/**/*.ts',
      'platform/ui/**/*.tsx',
      'platform/schema/**/*.ts',
      'platform/schema/**/*.tsx',
    ],
    rules: {
      'loomtiq/no-antd-styling': 'off',
      'no-restricted-imports': [
        'error',
        { patterns: [publicEntryOnly, jobsWrapperOnly, serverOnlyEntries] },
      ],
    },
  },
  {
    // The message catalogue is one list of every visible word, so its length is not a readability
    // finding; it moved here from platform/ui with its suppression (F01a).
    files: ['platform/i18n/src/en.ts'],
    rules: {
      'max-lines': 'off',
    },
  },
  {
    // @loomtiq/i18n is shared by the web kit and the field app, so it imports nothing outside itself.
    files: ['platform/i18n/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            publicEntryOnly,
            jobsWrapperOnly,
            serverOnlyEntries,
            {
              regex: String.raw`^(?!\.).+`,
              message: '@loomtiq/i18n imports nothing outside itself.',
            },
          ],
        },
      ],
    },
  },
  {
    // @loomtiq/tokens is shared by the web kit and the field app, so it imports nothing outside itself.
    files: ['platform/tokens/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            publicEntryOnly,
            jobsWrapperOnly,
            serverOnlyEntries,
            {
              regex: String.raw`^(?!\.).+`,
              message: '@loomtiq/tokens imports nothing outside itself.',
            },
          ],
        },
      ],
    },
  },
  {
    // The main entries of platform-decimal, platform-money and platform-quantity stay universal.
    files: [
      'platform/decimal/src/**/*.ts',
      'platform/money/src/**/*.ts',
      'platform/quantity/src/**/*.ts',
    ],
    ignores: ['platform/money/src/columns.ts', 'platform/quantity/src/columns.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            publicEntryOnly,
            jobsWrapperOnly,
            serverOnlyEntries,
            {
              regex: String.raw`(^|/)columns(\.ts)?$`,
              message: 'Only the server-only /columns entries use columns.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    // The rule's own tests hold the class names it rejects.
    files: ['tools/workspace-plugin/src/rules/no-antd-styling.*'],
    rules: {
      'loomtiq/no-antd-styling': 'off',
    },
  },
  {
    files: ['platform/write/src/envelope.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!zod$).*',
              message: '@loomtiq/write/envelope is a universal entry: it imports zod only.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['platform/jobs/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [publicEntryOnly] }],
    },
  },
  {
    files: ['platform/schema/core/src/**/*.ts'],
    rules: schemaSourceRules([{ regex: coreImportRegex(2), message: coreImportMessage }]),
  },
  {
    files: ['platform/schema/core/src/*.ts'],
    rules: schemaSourceRules([{ regex: coreImportRegex(1), message: coreImportMessage }]),
  },
  {
    files: ['platform/schema/grid/src/**/*.ts', 'platform/schema/grid/src/**/*.tsx'],
    rules: schemaSourceRules([{ regex: gridImportRegex(1), message: gridImportMessage }]),
  },
  {
    files: ['platform/schema/grid/src/*.ts', 'platform/schema/grid/src/*.tsx'],
    rules: schemaSourceRules([{ regex: gridImportRegex(0), message: gridImportMessage }]),
  },
  {
    files: ['platform/schema/form/src/**/*.ts', 'platform/schema/form/src/**/*.tsx'],
    rules: schemaSourceRules([{ regex: formImportRegex(1), message: formImportMessage }]),
  },
  {
    files: ['platform/schema/form/src/*.ts', 'platform/schema/form/src/*.tsx'],
    rules: schemaSourceRules([{ regex: formImportRegex(0), message: formImportMessage }]),
  },
  {
    files: ['platform/schema/designer/src/**/*.ts', 'platform/schema/designer/src/**/*.tsx'],
    rules: schemaSourceRules(designerImportPatterns(1)),
  },
  {
    files: ['platform/schema/designer/src/*.ts', 'platform/schema/designer/src/*.tsx'],
    rules: schemaSourceRules(designerImportPatterns(0)),
  },
  {
    // Schema tests and end-to-end specs read the shared fixtures and the policy scripts of the
    // same suite by relative path. Nothing else may cross a project boundary this way.
    files: [
      'platform/schema/*/test/**/*.ts',
      'platform/schema/*/test/**/*.tsx',
      'platform/schema/*/e2e/**/*.ts',
      'platform/schema/*/e2e/**/*.tsx',
      'platform/schema/playground/**/*.ts',
      'platform/schema/playground/**/*.tsx',
    ],
    rules: {
      // Tests index into fixtures whose shape they have just built.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@nx/enforce-module-boundaries': moduleBoundaries([
        String.raw`^(\.\./)+scripts/[a-z-]+\.mjs$`,
        String.raw`^(\.\./)+core/fixtures/[a-z.-]+\.json$`,
        String.raw`^(\.\./)+core/test/support/parity-sets\.(ts|js)$`,
      ]),
    },
  },
  {
    // The conformance suite is white-box by design. It reads the sources and fixtures of the
    // other schema packages by relative path.
    files: ['platform/schema/conformance/**/*.ts', 'platform/schema/conformance/**/*.tsx'],
    rules: {
      '@nx/enforce-module-boundaries': moduleBoundaries([
        String.raw`^(\.\./)+scripts/[a-z-]+\.mjs$`,
        String.raw`^(\.\./)+(core|form|grid|designer)/(src|fixtures)/.+`,
        String.raw`^(\.\./)+core/test/support/.+`,
      ]),
    },
  },
  {
    files: ['**/webpack.config.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    // Tests may use the test-only entries.
    files: [
      '**/tests/**/*.ts',
      '**/test/**/*.ts',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.integration.spec.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': 'off',
      // A describe block is one long function by design (R01).
      'max-lines-per-function': 'off',
      'max-lines': 'off',
    },
  },
  prettier,
);
