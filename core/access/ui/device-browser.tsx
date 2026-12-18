import { useMemo, useState } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { CountTabs, EmptyState, FilterBar, LookupSelect, ViewToggle } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { AssignmentPlace } from './admin-api';
import { DeviceCards } from './device-cards';
import { DeviceGrid } from './device-grid';
import { filterDevices, type DeviceSummary, type DeviceTab } from './device-model';

type DeviceView = 'table' | 'cards';

const ANY_BRANCH = 'all';

interface ToolbarProps {
  places: readonly AssignmentPlace[];
  text: string;
  onText: (text: string) => void;
  branchId: string;
  onBranch: (branchId: string) => void;
  view: DeviceView;
  onView: (view: DeviceView) => void;
}

/** Search and branch filter at the start, the Table and Cards choice at the end. */
function DeviceToolbar({ places, text, onText, branchId, onBranch, view, onView }: ToolbarProps) {
  const t = useMessages();
  return (
    <div
      className="lq-list-toolbar"
      style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
    >
      <FilterBar value={text} placeholderKey="access.devices.search" onSearch={onText}>
        <LookupSelect
          name="branchFilter"
          labelKey="access.assignment.branch"
          filter
          value={branchId}
          options={[
            { value: ANY_BRANCH, label: t('access.devices.allBranches') },
            ...places.map((place) => ({ value: place.id, label: place.name })),
          ]}
          onChange={onBranch}
        />
      </FilterBar>
      <ViewToggle<DeviceView>
        aria-label={t('access.userList.showAs')}
        value={view}
        onChange={onView}
        items={[
          { key: 'table', label: t('access.userList.table'), icon: 'rows' },
          { key: 'cards', label: t('access.userList.cards'), icon: 'cards' },
        ]}
      />
    </div>
  );
}

export interface DeviceBrowserProps {
  devices: readonly DeviceData[];
  summary: DeviceSummary;
  places: readonly AssignmentPlace[];
  branchName: (branchId: string) => string;
  now: Date;
  canRevoke: boolean;
  onRevoke: (device: DeviceData) => void;
}

/** One card: the Active and Inactive tabs, search and branch filter, and the devices as a table or cards. */
export function DeviceBrowser({ devices, summary, places, ...list }: DeviceBrowserProps) {
  const t = useMessages();
  const [tab, setTab] = useState<DeviceTab>('active');
  const [branchId, setBranchId] = useState(ANY_BRANCH);
  const [text, setText] = useState('');
  const [view, setView] = useState<DeviceView>('table');
  const { branchName } = list;
  const shown = useMemo(
    () =>
      filterDevices(
        devices,
        { tab, branchId: branchId === ANY_BRANCH ? '' : branchId, text },
        branchName,
      ),
    [devices, tab, branchId, text, branchName],
  );
  return (
    <section className="lq-list-card">
      <CountTabs
        aria-label={t('access.devices.tabs')}
        active={tab}
        onChange={(key) => {
          setTab(key === 'revoked' ? 'revoked' : 'active');
        }}
        items={[
          { key: 'active', label: t('list.tabs.active'), count: summary.activeCount },
          { key: 'revoked', label: t('list.tabs.inactive'), count: summary.revokedCount },
        ]}
      />
      <DeviceToolbar
        places={places}
        text={text}
        onText={setText}
        branchId={branchId}
        onBranch={setBranchId}
        view={view}
        onView={setView}
      />
      <DeviceList devices={shown} view={view} {...list} />
    </section>
  );
}

function DeviceList({
  devices,
  view,
  ...list
}: Omit<DeviceBrowserProps, 'summary' | 'places'> & { view: DeviceView }) {
  if (devices.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="access.devices.empty" />;
  }
  return view === 'table' ? (
    <DeviceGrid devices={devices} {...list} />
  ) : (
    <DeviceCards devices={devices} {...list} />
  );
}
