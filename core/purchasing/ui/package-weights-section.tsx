import type { PackageWeightReasons } from '@loomtiq/contracts';
import { ChipTabs, FormSection, InlineAlert, ScanField } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { PackageWeightRow, type ReceivedPackageRow } from './package-weight-row';
import type { PackageScan, ScanOutcome } from './use-package-scan';
import {
  packageFilterOrder,
  packageFilterWords,
  type ReceivedPackagesView,
} from './use-received-packages';
import type { WeighPackage } from './use-weigh-package';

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

const ignoreScan = () => undefined;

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
  packages: ReceivedPackagesView;
  reasons: PackageWeightReasons['rows'];
  reasonsMissing: number;
  confirmed: boolean;
}

function PackageList(props: PackageListProps) {
  const t = useMessages();
  const { packages } = props;
  return (
    <>
      <div ref={packages.scanRegion}>
        <PackageScanField disabled={props.confirmed} onScan={packages.scan.scan} />
      </div>
      <ScanStatus outcome={packages.scan.outcome} />
      {props.confirmed ? null : <ReasonsMissing count={props.reasonsMissing} />}
      <ChipTabs
        aria-label={t('purchasing.packages.filter.label')}
        active={packages.filter}
        onChange={packages.setFilter}
        items={packageFilterOrder.map((key) => ({
          key,
          label: t(packageFilterWords[key]),
          count: packages.filterCounts[key],
        }))}
      />
      {packages.shown.length === 0 ? (
        <p role="status">{t('purchasing.packages.empty')}</p>
      ) : (
        <PackageTable
          rows={packages.shown}
          editable={!props.confirmed}
          reasons={props.reasons}
          scan={packages.scan}
          weighing={packages.weighing}
        />
      )}
    </>
  );
}

function LoadedPackages(props: { packages: ReceivedPackagesView; confirmed: boolean }) {
  const t = useMessages();
  const { state } = props.packages;
  if (state.kind === 'loading') return null;
  if (state.kind === 'failed') {
    return <InlineAlert tone="error" title={t('purchasing.packages.failed')} />;
  }
  return (
    <PackageList
      packages={props.packages}
      reasons={state.reasons}
      reasonsMissing={state.packages.reasonsMissing}
      confirmed={props.confirmed}
    />
  );
}

export interface PackageWeightsSectionProps {
  /** Read by `useReceivedPackages`, which the screen calls so the scan box can sit elsewhere. */
  packages: ReceivedPackagesView;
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
          <LoadedPackages packages={props.packages} confirmed={props.confirmed} />
        )}
      </div>
    </FormSection>
  );
}
