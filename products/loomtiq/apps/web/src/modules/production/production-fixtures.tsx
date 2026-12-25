import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sampleItems, type FindItems } from '@loomtiq/production/ui';

export const productionGrants = (menu: string, ...actions: string[]) => [
  { module: 'production', menu, actions },
];

/** Finds the sample items whose code or name holds the text. */
export const findSampleItems: FindItems = (search) => {
  const text = search.toLowerCase();
  return Promise.resolve(
    sampleItems.filter(({ code, name }) => `${code} ${name}`.toLowerCase().includes(text)),
  );
};

export function renderInKit(
  node: ReactNode,
  colorScheme: 'light' | 'dark' = 'light',
): RenderResult {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      {node}
    </UiKitProvider>,
  );
}
