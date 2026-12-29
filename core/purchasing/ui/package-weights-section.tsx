import { useId } from 'react';
import type { PackageIssueReasons, PackageWeightReasons } from '@loomtiq/contracts';
import {
  ChipTabs,
  HeldCommandNotice,
  InlineAlert,
  PlanTableCard,
  SectionCard,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { PackageWeightRow, type ReceivedPackageRow } from './package-weight-row';
import type { PackageScan } from './use-package-scan';
import {
  packageFilterOrder,
  packageFilterWords,
  type ReceivedPackagesView,
} from './use-received-packages';
import type { FlagPackageIssue } from './use-flag-package-issue';
import type { PackageCommandState } from './use-package-command';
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
  'purchasing.packages.column.issues',
] as const satisfies readonly MessageKey[];

const numericColumns: ReadonlySet<MessageKey> = new Set([
  'purchasing.packages.column.quantity',
  'purchasing.packages.column.declared',
  'purchasing.packages.column.measured',
  'purchasing.packages.column.difference',
]);

interface PackageTableProps {
  rows: readonly ReceivedPackageRow[];
  editable: boolean;
  reasons: PackageWeightReasons['rows'];
  scan: PackageScan;
  weighing: WeighPackage;
  flagging: FlagPackageIssue;
  /** The id of the line that says why no package can be flagged; undefined when one can. */
  flagTurnedOffNoteId: string | undefined;
}

function PackageTable(props: PackageTableProps) {
  const t = useMessages();
  const { rows, editable, reasons, scan, weighing } = props;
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
            held={weighing.held}
            onWeigh={weighing.weigh}
            flagging={props.flagging}
            flagTurnedOffNoteId={props.flagTurnedOffNoteId}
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

interface PackageListProps {
  packages: ReceivedPackagesView;
  reasons: PackageWeightReasons['rows'];
  /** Without one no package can be flagged; null when they could not be read. */
  issueReasons: PackageIssueReasons['rows'] | null;
  reasonsMissing: number;
  confirmed: boolean;
}

function PackageFilters({ packages }: { packages: ReceivedPackagesView }) {
  const t = useMessages();
  return (
    <ChipTabs
      aria-label={t('purchasing.packages.filter.label')}
      active={packages.filter}
      // Another filter could hide the package whose weighing or flag has to be sent again.
      disabled={packages.weighing.held !== null || packages.flagging.held !== null}
      onChange={packages.setFilter}
      items={packageFilterOrder.map((key) => ({
        key,
        label: t(packageFilterWords[key]),
        count: packages.filterCounts[key],
      }))}
    />
  );
}

/** Why no package can be flagged; null when one can. */
function flagTurnedOffWords(reasons: PackageIssueReasons['rows'] | null): MessageKey | null {
  if (reasons === null) return 'purchasing.packageIssue.reasonsFailed';
  return reasons.length === 0 ? 'purchasing.packageIssue.notAvailable' : null;
}

function PackageList(props: PackageListProps) {
  const t = useMessages();
  const { packages } = props;
  const turnedOffNoteId = useId();
  const turnedOffWords = props.confirmed ? null : flagTurnedOffWords(props.issueReasons);
  return (
    <>
      {props.confirmed ? null : <ReasonsMissing count={props.reasonsMissing} />}
      {turnedOffWords ? (
        <p id={turnedOffNoteId} className="lq-section-note">
          {t(turnedOffWords)}
        </p>
      ) : null}
      {packages.shown.length === 0 ? (
        <p role="status">{t('purchasing.packages.empty')}</p>
      ) : (
        <PlanTableCard label={t('purchasing.packages.region')}>
          <PackageTable
            rows={packages.shown}
            editable={!props.confirmed}
            reasons={props.reasons}
            scan={packages.scan}
            weighing={packages.weighing}
            flagging={packages.flagging}
            flagTurnedOffNoteId={turnedOffWords ? turnedOffNoteId : undefined}
          />
        </PlanTableCard>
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
      issueReasons={state.issueReasons}
      reasonsMissing={state.packages.reasonsMissing}
      confirmed={props.confirmed}
    />
  );
}

/** What an offered command came to, when its package is not in the table to say it there. */
function FailureOutsideTable(props: {
  packages: ReceivedPackagesView;
  failed: PackageCommandState<unknown>['failed'];
}) {
  const { packages, failed } = props;
  const isInTable =
    packages.state.kind === 'ready' &&
    packages.shown.some((row) => row.packageId === failed?.packageId);
  if (failed === null || isInTable) return null;
  return <InlineAlert tone="error" title={failed.message} />;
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
  const hasDraft = props.goodsReceiptId !== null;
  const { weighing, flagging } = props.packages;
  const filtersShown = hasDraft && props.packages.state.kind === 'ready';
  return (
    <SectionCard
      title={t('purchasing.packages.title')}
      headerEnd={filtersShown ? <PackageFilters packages={props.packages} /> : undefined}
    >
      <HeldCommandNotice
        offer={weighing.offer}
        isBusy={weighing.isBusy}
        onSendAgain={() => void weighing.sendHeld()}
        onDrop={weighing.dropOffer}
      />
      <HeldCommandNotice
        offer={flagging.offer}
        subject={t('purchasing.packageIssue.flag')}
        isBusy={flagging.isBusy}
        onSendAgain={() => void flagging.sendHeld()}
        onDrop={flagging.dropOffer}
      />
      <FailureOutsideTable packages={props.packages} failed={weighing.failed} />
      <FailureOutsideTable packages={props.packages} failed={flagging.failed} />
      <div className="lq-field-wide">
        {hasDraft ? (
          <LoadedPackages packages={props.packages} confirmed={props.confirmed} />
        ) : (
          <p>{t('purchasing.packages.hint')}</p>
        )}
      </div>
    </SectionCard>
  );
}
