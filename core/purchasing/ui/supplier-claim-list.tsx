import { useCallback, useState } from 'react';
import {
  openSupplierClaimStatuses,
  supplierClaimStatuses,
  type SupplierClaim,
  type SupplierClaimListQuery,
} from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  LoadMore,
  LookupSelect,
  PlanTableCard,
  usePagedLoad,
  type PagedState,
  type SelectOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { SupplierClaimDrawer } from './supplier-claim-drawer';
import { SupplierClaimTable } from './supplier-claim-table';
import { claimStatusWords, type ClaimReason } from './supplier-claim-words';
import type { SupplierClaimsApi } from './supplier-claims-api';
import { useKnownSuppliers } from './use-known-suppliers';

const LIST_PAGE_SIZE = 50;

const STILL_OPEN = 'stillOpen';
const ALL = 'all';

const statusChoices = [STILL_OPEN, ...supplierClaimStatuses, ALL] as const;

interface FilterValues {
  status: (typeof statusChoices)[number];
  /** Empty for every supplier. */
  supplierId: string;
}

/** The page opens with what still asks something of a supplier. */
const firstFilters: FilterValues = { status: STILL_OPEN, supplierId: '' };

function statusesOf(status: FilterValues['status']): SupplierClaimListQuery['statuses'] {
  if (status === ALL) return undefined;
  return status === STILL_OPEN ? [...openSupplierClaimStatuses] : [status];
}

function Filters({
  values,
  suppliers,
  onChange,
}: {
  values: FilterValues;
  suppliers: readonly SelectOption<string>[];
  onChange: (values: FilterValues) => void;
}) {
  const t = useMessages();
  const allLabel = t('purchasing.claims.filter.all');
  return (
    <div className="lq-form-grid">
      <LookupSelect
        labelKey="purchasing.claims.filter.status"
        name="status"
        filter
        value={values.status}
        options={[
          { value: STILL_OPEN, label: t('purchasing.claims.filter.stillOpen') },
          ...supplierClaimStatuses.map((status) => ({
            value: status,
            label: t(claimStatusWords[status]),
          })),
          { value: ALL, label: allLabel },
        ]}
        onChange={(chosen) => {
          const status = statusChoices.find((choice) => choice === chosen);
          if (status !== undefined) onChange({ ...values, status });
        }}
      />
      <LookupSelect
        labelKey="purchasing.claims.filter.supplier"
        name="supplierId"
        filter
        placeholder={allLabel}
        value={values.supplierId}
        options={[{ value: '', label: allLabel }, ...suppliers]}
        onChange={(supplierId) => onChange({ ...values, supplierId })}
      />
    </div>
  );
}

function Results({
  state,
  reasons,
  onOpenClaim,
  onShowAll,
  onRetry,
}: {
  state: PagedState<SupplierClaim>;
  reasons: readonly ClaimReason[];
  onOpenClaim: (claimId: string) => void;
  /** Left out when every claim is asked for already. */
  onShowAll: (() => void) | undefined;
  onRetry: () => void;
}) {
  if (state.kind === 'loading') return <LoadingState />;
  if (state.kind === 'failed') {
    return <ErrorState titleKey="purchasing.claims.loadFailed" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return onShowAll ? (
      <EmptyState
        kind="no-match"
        titleKey="purchasing.claims.empty"
        actionKey="list.clearFilters"
        onAction={onShowAll}
      />
    ) : (
      <EmptyState kind="nothing-yet" titleKey="purchasing.claims.empty.nothingYet" />
    );
  }
  return <SupplierClaimTable claims={state.rows} reasons={reasons} onOpenClaim={onOpenClaim} />;
}

export interface SupplierClaimListProps {
  api: SupplierClaimsApi;
  /** The packs' reasons, so a claim says its reason in words. */
  reasons: readonly ClaimReason[];
  /** The person may settle and withdraw claims (`purchasing.goods-receipt.approve`). */
  canApprove: boolean;
}

/** What is claimed from suppliers, and what of it is still open. */
export function SupplierClaimList({ api, reasons, canApprove }: SupplierClaimListProps) {
  const t = useMessages();
  const [filters, setFilters] = useState(firstFilters);
  const [openedClaimId, setOpenedClaimId] = useState<string | null>(null);
  const { status, supplierId } = filters;
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.claims({
        pageSize: LIST_PAGE_SIZE,
        statuses: statusesOf(status),
        ...(supplierId === '' ? {} : { supplierId }),
        ...(pageToken === undefined ? {} : { pageToken }),
      }),
    [api, status, supplierId],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const suppliers = useKnownSuppliers(state);
  const showsAll = status === ALL && supplierId === '';

  return (
    <>
      <PlanTableCard
        label={t('purchasing.claims.title')}
        toolbar={<Filters values={filters} suppliers={suppliers} onChange={setFilters} />}
        footer={
          state.kind === 'ready' && state.nextPageToken !== null ? (
            <LoadMore
              nextPageToken={state.nextPageToken}
              isLoadingMore={state.isLoadingMore}
              hasFailed={state.hasLoadMoreFailed}
              onLoadMore={loadMore}
            />
          ) : null
        }
      >
        <Results
          state={state}
          reasons={reasons}
          onOpenClaim={setOpenedClaimId}
          onShowAll={showsAll ? undefined : () => setFilters({ status: ALL, supplierId: '' })}
          onRetry={retry}
        />
      </PlanTableCard>
      {openedClaimId === null ? null : (
        <SupplierClaimDrawer
          api={api}
          claimId={openedClaimId}
          reasons={reasons}
          canApprove={canApprove}
          onClose={() => setOpenedClaimId(null)}
          onChanged={retry}
        />
      )}
    </>
  );
}
