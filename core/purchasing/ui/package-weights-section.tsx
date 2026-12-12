import { useEffect, useState } from 'react';
import type { ReceivedPackages } from '@loomtiq/contracts';
import { ChipTabs, FormSection, InlineAlert } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { isBeyondTolerance, PackageWeightRow, type ReceivedPackageRow } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';

type PackageFilter = 'all' | 'not_weighed' | 'beyond';

const filterOrder = ['all', 'not_weighed', 'beyond'] as const satisfies readonly PackageFilter[];

const filterWords = {
  all: 'purchasing.packages.filter.all',
  not_weighed: 'purchasing.packages.filter.notWeighed',
  beyond: 'purchasing.packages.filter.beyond',
} as const satisfies Record<PackageFilter, MessageKey>;

const columnWords = [
  'purchasing.packages.column.package',
  'purchasing.packages.column.lot',
  'purchasing.packages.column.quantity',
  'purchasing.packages.column.declared',
  'purchasing.packages.column.measured',
  'purchasing.packages.column.difference',
  'purchasing.packages.column.status',
  'purchasing.packages.column.reason',
] as const satisfies readonly MessageKey[];

const numericColumns: ReadonlySet<MessageKey> = new Set([
  'purchasing.packages.column.quantity',
  'purchasing.packages.column.declared',
  'purchasing.packages.column.measured',
  'purchasing.packages.column.difference',
]);

type PackagesState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; packages: ReceivedPackages };

const matchesFilter = {
  all: () => true,
  not_weighed: (row: ReceivedPackageRow) => row.weighing === null,
  beyond: isBeyondTolerance,
} as const satisfies Record<PackageFilter, (row: ReceivedPackageRow) => boolean>;

/** Loads again when the receipt is confirmed, so the list shows what was posted. */
function usePackages(
  api: PurchasingReceivingApi,
  goodsReceiptId: string,
  confirmed: boolean,
): PackagesState {
  const [state, setState] = useState<PackagesState>({ kind: 'loading' });
  useEffect(() => {
    let stale = false;
    api.receivedPackages(goodsReceiptId).then(
      (packages) => {
        if (stale) return;
        setState(packages ? { kind: 'ready', packages } : { kind: 'failed' });
      },
      () => {
        if (!stale) setState({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [api, goodsReceiptId, confirmed]);
  return state;
}

function PackageTable({ rows }: { rows: readonly ReceivedPackageRow[] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.packages.title')}>
      <thead>
        <tr>
          {columnWords.map((word) => (
            <th key={word} scope="col" className={numericColumns.has(word) ? 'lq-qty' : undefined}>
              {t(word)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <PackageWeightRow key={row.packageId} row={row} />
        ))}
      </tbody>
    </table>
  );
}

function ReasonsMissing({ count }: { count: number }) {
  const t = useMessages();
  if (count === 0) return null;
  const title =
    count === 1
      ? t('purchasing.packages.reasonsMissing.one')
      : t('purchasing.packages.reasonsMissing.many', { count });
  return <InlineAlert tone="warning" title={title} />;
}

function PackageList(props: { packages: ReceivedPackages; confirmed: boolean }) {
  const t = useMessages();
  const [filter, setFilter] = useState<PackageFilter>('all');
  const { rows } = props.packages;
  const shown = rows.filter(matchesFilter[filter]);
  return (
    <>
      {props.confirmed ? null : <ReasonsMissing count={props.packages.reasonsMissing} />}
      <ChipTabs
        aria-label={t('purchasing.packages.filter.label')}
        active={filter}
        onChange={setFilter}
        items={filterOrder.map((key) => ({
          key,
          label: t(filterWords[key]),
          count: rows.filter(matchesFilter[key]).length,
        }))}
      />
      {shown.length === 0 ? (
        <p role="status">{t('purchasing.packages.empty')}</p>
      ) : (
        <PackageTable rows={shown} />
      )}
    </>
  );
}

function LoadedPackages(props: {
  api: PurchasingReceivingApi;
  goodsReceiptId: string;
  confirmed: boolean;
}) {
  const t = useMessages();
  const state = usePackages(props.api, props.goodsReceiptId, props.confirmed);
  if (state.kind === 'loading') return null;
  if (state.kind === 'failed') {
    return <InlineAlert tone="error" title={t('purchasing.packages.failed')} />;
  }
  return <PackageList packages={state.packages} confirmed={props.confirmed} />;
}

export interface PackageWeightsSectionProps {
  api: PurchasingReceivingApi;
  /** Null until the first save or Start unloading creates the draft. */
  goodsReceiptId: string | null;
  /** A confirmed receipt shows its packages as they were posted. */
  confirmed: boolean;
}

/** Every declared package with its declared and measured gross weight, the result and the reason. */
export function PackageWeightsSection(props: PackageWeightsSectionProps) {
  const t = useMessages();
  return (
    <FormSection titleKey="purchasing.packages.title">
      <div className="lq-field-wide">
        {props.goodsReceiptId === null ? (
          <p>{t('purchasing.packages.hint')}</p>
        ) : (
          <LoadedPackages
            api={props.api}
            goodsReceiptId={props.goodsReceiptId}
            confirmed={props.confirmed}
          />
        )}
      </div>
    </FormSection>
  );
}
