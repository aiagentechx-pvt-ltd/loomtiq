import { MainAside, ScanField, Stack } from '@loomtiq/ui/form';
import { greetingKey, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { NextUpCard, WatchOutCard } from './home-slot-cards';
import type { InventoryReadApi } from './inventory-read-api';
import { StockByStateCard } from './stock-by-state-card';

const crumbs: Crumb[] = [{ labelKey: 'nav.inventory' }, { labelKey: 'nav.inventory.home' }];

export interface StorekeeperHomeProps {
  api: InventoryReadApi;
  /** Called with the state's key; the app opens the stock explorer filtered to it. */
  onOpenState: (stateKey: string) => void;
  /** Called by the Open stock explorer link; without it the link is not drawn. */
  onOpenStock?: () => void;
  /** Who is greeted. Without it the title is the screen's name. */
  personName?: string;
}

/** The scan box of the mockup, turned off: looking up by scan is not built. */
function ScanSlot() {
  return (
    <div className="lq-page-actions">
      <ScanField
        labelKey="inventory.home.scan.label"
        hintKey="inventory.home.scan.reason"
        disabled
        autoFocus={false}
        onScan={() => {}}
      />
    </div>
  );
}

/** The task and alert slots beside the branch's stock by state. Reads only. */
export function StorekeeperHome({
  api,
  onOpenState,
  onOpenStock,
  personName,
}: StorekeeperHomeProps) {
  const t = useMessages();
  return (
    <PageFrame
      crumbs={crumbs}
      // The hour is read on each render, as My Home does: an open page keeps its greeting until it renders again.
      titleKey={personName === undefined ? 'nav.inventory.home' : greetingKey(new Date())}
      titleVars={personName === undefined ? undefined : { name: personName }}
      subtitle={t('inventory.home.subtitle')}
      actions={<ScanSlot />}
    >
      <MainAside
        main={<NextUpCard />}
        aside={
          <Stack>
            <WatchOutCard />
            <StockByStateCard api={api} onOpenState={onOpenState} onOpenStock={onOpenStock} />
          </Stack>
        }
      />
    </PageFrame>
  );
}
