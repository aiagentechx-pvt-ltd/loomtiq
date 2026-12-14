import { stockCountStates, type StockCountListQuery } from '@loomtiq/contracts';
import { Button, Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type CountState = StockCountListQuery['state'];

const stateLabelKeys = {
  counting: 'inventory.stockCount.list.state.counting',
  review: 'inventory.stockCount.list.state.review',
  posted: 'inventory.stockCount.list.state.posted',
  cancelled: 'inventory.stockCount.list.state.cancelled',
} as const satisfies Record<NonNullable<CountState>, string>;

export const allStockCountStatesFilter = '' as const;
export type StockCountStateFilter = typeof allStockCountStatesFilter | NonNullable<CountState>;

export function StockCountListToolbar({
  stateFilter,
  onStateFilterChange,
  canOpen,
  onOpen,
}: {
  stateFilter: StockCountStateFilter;
  onStateFilterChange: (state: StockCountStateFilter) => void;
  canOpen: boolean;
  onOpen: () => void;
}) {
  const t = useMessages();
  const filterOptions: SelectOption<StockCountStateFilter>[] = [
    { value: allStockCountStatesFilter, label: t('inventory.stockCount.list.state.all') },
    ...stockCountStates.map((value) => ({
      value,
      label: t(stateLabelKeys[value]),
    })),
  ];
  return (
    <>
      <Select
        aria-label={t('inventory.stockCount.list.state')}
        variant="filled"
        value={stateFilter}
        options={filterOptions}
        onChange={onStateFilterChange}
      />
      {canOpen ? (
        <Button primary onClick={onOpen}>
          {t('inventory.stockCount.list.open')}
        </Button>
      ) : null}
    </>
  );
}
