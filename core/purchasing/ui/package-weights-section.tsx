import { useEffect, useRef, useState } from 'react';
import type { PackageWeightReasons, ReceivedPackages } from '@loomtiq/contracts';
import { ChipTabs, FormSection, InlineAlert, ScanField } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { isBeyondTolerance, PackageWeightRow, type ReceivedPackageRow } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { usePackageScan, type PackageScan, type ScanOutcome } from './use-package-scan';
import { useWeighPackage, type WeighPackage } from './use-weigh-package';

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
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; packages: ReceivedPackages; reasons: PackageWeightReasons['rows'] };

const ignoreScan = () => undefined;

const matchesFilter = {
  all: () => true,
  not_weighed: (row: ReceivedPackageRow) => row.weighing === null,
  beyond: isBeyondTolerance,
} as const satisfies Record<PackageFilter, (row: ReceivedPackageRow) => boolean>;

/** Loads again when the receipt is confirmed, so the list shows what was posted, and on `reload`. */
function usePackages(
  api: PurchasingReceivingApi,
  goodsReceiptId: string,
  confirmed: boolean,
): { state: PackagesState; reload: () => void } {
  const [state, setState] = useState<PackagesState>({ kind: 'loading' });
  const [loadCount, setLoadCount] = useState(0);
  useEffect(() => {
    let stale = false;
    Promise.all([api.receivedPackages(goodsReceiptId), api.packageWeightReasons()]).then(
      ([packages, reasons]) => {
        if (stale) return;
        setState(
          packages ? { kind: 'ready', packages, reasons: reasons.rows } : { kind: 'failed' },
        );
      },
      () => {
        if (!stale) setState({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [api, goodsReceiptId, confirmed, loadCount]);
  return { state, reload: () => setLoadCount((count) => count + 1) };
}

interface PackageTableProps {
  rows: readonly ReceivedPackageRow[];
  editable: boolean;
  reasons: PackageWeightReasons['rows'];
  scan: PackageScan;
  weighing: WeighPackage;
}

function PackageTable({ rows, editable, reasons, scan, weighing }: PackageTableProps) {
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
          <PackageWeightRow
            key={row.packageId}
            row={row}
            editable={editable}
            reasons={reasons}
            highlighted={scan.highlightedId === row.packageId}
            focusSignal={scan.focusSignal}
            failure={weighing.failed?.packageId === row.packageId ? weighing.failed.message : null}
            onWeigh={weighing.weigh}
          />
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

function PackageScanField(props: { disabled: boolean; onScan: (code: string) => void }) {
  return (
    <ScanField
      labelKey="purchasing.packages.scan.label"
      hintKey="purchasing.packages.scan.hint"
      disabled={props.disabled}
      autoFocus={false}
      onScan={props.onScan}
    />
  );
}

function ScanStatus({ outcome }: { outcome: ScanOutcome | null }) {
  const t = useMessages();
  if (outcome === null) return null;
  const text =
    outcome.kind === 'found'
      ? t('purchasing.packages.scan.found', {
          code: outcome.row.packageCode,
          label: outcome.row.label,
        })
      : t('purchasing.packages.scan.unknown', { code: outcome.code });
  return <p role="status">{text}</p>;
}

interface PackageListProps {
  api: PurchasingReceivingApi;
  goodsReceiptId: string;
  packages: ReceivedPackages;
  reasons: PackageWeightReasons['rows'];
  confirmed: boolean;
  reload: () => void;
}

function PackageList(props: PackageListProps) {
  const t = useMessages();
  const [filter, setFilter] = useState<PackageFilter>('all');
  const scanRegion = useRef<HTMLDivElement>(null);
  const { rows } = props.packages;
  const shown = rows.filter(matchesFilter[filter]);
  const scan = usePackageScan(rows, () => setFilter('all'));
  const weighing = useWeighPackage({
    api: props.api,
    goodsReceiptId: props.goodsReceiptId,
    onRecorded: () => {
      props.reload();
      scanRegion.current?.querySelector('input')?.focus();
    },
  });
  return (
    <>
      <div ref={scanRegion}>
        <PackageScanField disabled={props.confirmed} onScan={scan.scan} />
      </div>
      <ScanStatus outcome={scan.outcome} />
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
        <PackageTable
          rows={shown}
          editable={!props.confirmed}
          reasons={props.reasons}
          scan={scan}
          weighing={weighing}
        />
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
  const { state, reload } = usePackages(props.api, props.goodsReceiptId, props.confirmed);
  if (state.kind === 'loading') return null;
  if (state.kind === 'failed') {
    return <InlineAlert tone="error" title={t('purchasing.packages.failed')} />;
  }
  return (
    <PackageList
      api={props.api}
      goodsReceiptId={props.goodsReceiptId}
      packages={state.packages}
      reasons={state.reasons}
      confirmed={props.confirmed}
      reload={reload}
    />
  );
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
          <>
            <PackageScanField disabled onScan={ignoreScan} />
            <p>{t('purchasing.packages.hint')}</p>
          </>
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
