import { inspectionRequestStates, type WorklistPage, type WorklistRow } from '@loomtiq/contracts';
import { Tabs } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type RequestState = WorklistRow['state'];

/** The tab that shows every state. */
export const ALL_STATES = 'all';

export type StateTab = RequestState | typeof ALL_STATES;

export interface StateTabsProps {
  active: StateTab;
  countsByState: WorklistPage['countsByState'];
  onChange: (tab: StateTab) => void;
}

function isStateTab(key: string): key is StateTab {
  return key === ALL_STATES || inspectionRequestStates.some((state) => state === key);
}

export function StateTabs({ active, countsByState, onChange }: StateTabsProps) {
  const t = useMessages();
  const countOf = (state: RequestState) =>
    countsByState.find((entry) => entry.state === state)?.count ?? 0;
  const total = countsByState.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <Tabs
      aria-label={t('quality.tabs')}
      active={active}
      items={[
        { key: ALL_STATES, label: `${t('quality.filter.all')} (${total})` },
        ...inspectionRequestStates.map((state) => ({
          key: state,
          label: `${t(`quality.state.${state}`)} (${countOf(state)})`,
        })),
      ]}
      onChange={(key) => {
        if (isStateTab(key)) {
          onChange(key);
        }
      }}
    />
  );
}
