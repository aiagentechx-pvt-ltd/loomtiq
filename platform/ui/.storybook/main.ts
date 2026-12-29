import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';
import { mergeConfig } from 'vite';

function source(path: string): string {
  return fileURLToPath(new URL(path, import.meta.url));
}

const config: StorybookConfig = {
  stories: [
    '../src/**/*.stories.tsx',
    '../../../core/org/ui/*.stories.tsx',
    '../../../core/master-data/ui/*.stories.tsx',
    '../../../core/access/ui/*.stories.tsx',
    '../../../core/inventory/ui/*.stories.tsx',
    '../../../core/gate/ui/*.stories.tsx',
    '../../../core/purchasing/ui/*.stories.tsx',
    '../../../core/quality/ui/*.stories.tsx',
    '../../../core/shipping/ui/*.stories.tsx',
    '../../../core/integration/ui/*.stories.tsx',
    '../../../core/production/ui/*.stories.tsx',
    '../../../products/loomtiq/modules/fabric-inspection/ui/*.stories.tsx',
  ],
  addons: ['@storybook/addon-a11y'],
  framework: '@storybook/react-vite',
  async viteFinal(config) {
    return mergeConfig(config, {
      resolve: {
        alias: [
          { find: '@loomtiq/ui/form', replacement: source('../src/form/entry.ts') },
          { find: '@loomtiq/ui/grid', replacement: source('../src/grid/index.ts') },
          { find: '@loomtiq/i18n', replacement: source('../../i18n/src/index.ts') },
          { find: '@loomtiq/tokens', replacement: source('../../tokens/src/index.ts') },
          { find: '@loomtiq/csv', replacement: source('../../csv/src/index.ts') },
          { find: '@loomtiq/decimal', replacement: source('../../decimal/src/index.ts') },
          { find: '@loomtiq/money', replacement: source('../../money/src/index.ts') },
          { find: '@loomtiq/quantity', replacement: source('../../quantity/src/index.ts') },
          { find: '@loomtiq/ui/shell', replacement: source('../src/shell/entry.ts') },
          { find: '@loomtiq/ui', replacement: source('../src/index.ts') },
          {
            find: '@loomtiq/ui/layout-screen',
            replacement: source('../src/shell/layout/screen/entry.ts'),
          },
          {
            find: '@loomtiq/contracts',
            replacement: source('../../../core/contracts/src/index.ts'),
          },
          {
            find: '@loomtiq/write/envelope',
            replacement: source('../../../platform/write/src/envelope.ts'),
          },
          {
            find: '@loomtiq/org/ui',
            replacement: source('../../../core/org/ui/index.ts'),
          },
          {
            find: '@loomtiq/access/ui',
            replacement: source('../../../core/access/ui/index.ts'),
          },
          {
            find: '@loomtiq/inventory/ui',
            replacement: source('../../../core/inventory/ui/index.ts'),
          },
          {
            find: '@loomtiq/purchasing/ui',
            replacement: source('../../../core/purchasing/ui/index.ts'),
          },
          {
            find: '@loomtiq/quality/ui',
            replacement: source('../../../core/quality/ui/index.ts'),
          },
        ],
      },
    });
  },
};

export default config;
