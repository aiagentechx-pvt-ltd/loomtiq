import { QuickAccess, UiKitProvider, type QuickAccessItem } from '@loomtiq/ui/shell';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { webRoutes } from '../modules/registry';
import { supplierRoutes } from '../modules/supplier-routes';

afterEach(cleanup);

/** One tile for each module that a registered screen names, whoever may open it. */
function oneTilePerModule(): QuickAccessItem[] {
  const tiles = new Map<string, QuickAccessItem>();
  for (const { nav, title } of [...webRoutes, ...supplierRoutes]) {
    if (nav) {
      tiles.set(nav.group, { key: nav.group, iconKey: nav.group, labelKey: title.moduleKey });
    }
  }
  return [...tiles.values()];
}

describe('module icons', () => {
  it('#1369 TC11 every module on the menu has an icon in the kit, so none shows letters', () => {
    const tiles = oneTilePerModule();
    render(
      <UiKitProvider>
        <QuickAccess
          placed={tiles}
          available={tiles}
          limit={tiles.length}
          onOpen={() => undefined}
          onChange={() => undefined}
        />
      </UiKitProvider>,
    );
    const wells = [...document.querySelectorAll('.lq-quick-well')];
    // The Add tile has a well too.
    expect(wells).toHaveLength(tiles.length + 1);
    expect(wells.filter((well) => well.querySelector('svg') === null)).toEqual([]);
  });
});
