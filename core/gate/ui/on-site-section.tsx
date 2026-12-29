import { useState, type ReactNode } from 'react';
import type { GateVisit, WaitingStatus } from '@loomtiq/contracts';
import { ErrorState, LoadingState, LoadMore, PlanTableCard, SectionCard } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { AssignDoorDialog } from './assign-door-dialog';
import type { GateDoors } from './dock-door-select';
import type { GateApi } from './gate-api';
import { OnSiteTable } from './on-site-table';
import type { LoadState } from './use-on-site-load';

/** "1 vehicle", "{count} vehicles", or "{count} or more vehicles" while another page exists. */
function onSiteCountKey(
  count: number,
  hasMore: boolean,
): 'gate.onSite.count' | 'gate.onSite.countOne' | 'gate.onSite.countMore' {
  if (hasMore) return 'gate.onSite.countMore';
  return count === 1 ? 'gate.onSite.countOne' : 'gate.onSite.count';
}

function VehicleCount({ load }: { load: LoadState }) {
  const t = useMessages();
  if (load.kind !== 'ready') return null;
  const count = load.visits.length;
  return <>{t(onSiteCountKey(count, load.nextPageToken !== null), { count })}</>;
}

interface OnSiteSectionProps {
  api: GateApi;
  load: LoadState;
  waitingByReceipt: ReadonlyMap<string, WaitingStatus>;
  canRecordGateOut: boolean;
  doors: GateDoors | undefined;
  canAssignDoor: boolean;
  selectedVisitId: string | null;
  onSelect: (visitId: string) => void;
  /** Drawn under the table, inside the card. */
  below?: ReactNode;
  onRefresh: () => void;
  onRetry: () => void;
  onLoadMore: () => void;
}

/** The vehicles on site, page by page, and the choice of a dock for one of them. */
export function OnSiteSection(props: OnSiteSectionProps) {
  const t = useMessages();
  // Kept here and not in a row: a refresh may drop the row while a door is being given.
  const [assigning, setAssigning] = useState<GateVisit | null>(null);
  return (
    <SectionCard title={t('gate.onSite.title')} headerEnd={<VehicleCount load={props.load} />}>
      {props.load.kind === 'loading' ? <LoadingState /> : null}
      {props.load.kind === 'failed' ? (
        <ErrorState titleKey="gate.onSite.loadFailed" onRetry={props.onRetry} />
      ) : null}
      {props.load.kind === 'ready' ? (
        <PlanTableCard
          label={t('gate.onSite.table')}
          footer={
            props.load.nextPageToken === null ? undefined : (
              <LoadMore
                nextPageToken={props.load.nextPageToken}
                isLoadingMore={props.load.isLoadingMore}
                hasFailed={props.load.hasLoadMoreFailed}
                onLoadMore={props.onLoadMore}
              />
            )
          }
        >
          <OnSiteTable
            api={props.api}
            visits={props.load.visits}
            waitingByReceipt={props.waitingByReceipt}
            canRecordGateOut={props.canRecordGateOut}
            hasDoors={props.doors !== undefined}
            onAssignDoor={props.canAssignDoor ? setAssigning : undefined}
            selectedVisitId={props.selectedVisitId}
            onSelect={props.onSelect}
            onChanged={props.onRefresh}
          />
        </PlanTableCard>
      ) : null}
      {props.doors && assigning ? (
        <AssignDoorDialog
          api={props.api}
          visit={assigning}
          doors={props.doors}
          onChanged={props.onRefresh}
          onClose={() => setAssigning(null)}
        />
      ) : null}
      {props.below}
    </SectionCard>
  );
}
