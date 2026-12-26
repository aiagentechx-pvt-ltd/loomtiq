import { useEffect, useRef, useState } from 'react';
import type { PackageWeightReasons, ReceivedPackages } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import {
  Button,
  Input,
  quantityText,
  Select,
  StatusChip,
  textOrDash,
  unitSymbol,
  type ChipTone,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { PackageIssueList } from './package-issue-list';
import type { FlagPackageIssue } from './use-flag-package-issue';
import type { WeighPackage } from './use-weigh-package';

export type ReceivedPackageRow = ReceivedPackages['rows'][number];

export type PackageWeightStatus = 'within' | 'over' | 'under' | 'not_checked' | 'not_weighed';

const statusTones = {
  within: 'success',
  over: 'warning',
  under: 'warning',
  not_checked: 'neutral',
  not_weighed: 'neutral',
} as const satisfies Record<PackageWeightStatus, ChipTone>;

export const statusWords = {
  within: 'purchasing.packages.status.within',
  over: 'purchasing.packages.status.over',
  under: 'purchasing.packages.status.under',
  not_checked: 'purchasing.packages.status.notChecked',
  not_weighed: 'purchasing.packages.status.notWeighed',
} as const satisfies Record<PackageWeightStatus, MessageKey>;

/** A package with no weighing yet is not weighed, whatever it declares. */
function weightStatusOf(row: ReceivedPackageRow): PackageWeightStatus {
  if (row.declaredGrossWeight === null) return 'not_checked';
  return row.weighing === null ? 'not_weighed' : row.weighing.result;
}

export function isBeyondTolerance(row: ReceivedPackageRow): boolean {
  const status = weightStatusOf(row);
  return status === 'over' || status === 'under';
}

const MINUS = '−';

/** A decimal with its sign shown: `−3`, `+3` or `0`. */
export function signed(value: string): string {
  if (value.startsWith('-')) return `${MINUS}${value.slice(1)}`;
  return compareDecimal(value, '0') > 0 ? `+${value}` : value;
}

/** For example `−0.8 kg (−2.6%)`, the format of the confirm screen's weight row. */
export function differenceText(weighing: NonNullable<ReceivedPackageRow['weighing']>): string {
  if (weighing.difference === null || weighing.differencePercent === null) {
    return textOrDash(null);
  }
  const amount = `${signed(weighing.difference.value)} ${unitSymbol(weighing.difference.unit)}`;
  return `${amount} (${signed(weighing.differencePercent)}%)`;
}

interface WeighProps {
  row: ReceivedPackageRow;
  /** The weighing whose result is not known: only its own package can send it again. */
  held: WeighPackage['held'];
  onWeigh: WeighPackage['weigh'];
}

/** The gross weight in the declared unit. Enter or Save sends it, and sends a held one again. */
function WeightEntry({ row, held, onWeigh }: WeighProps) {
  const t = useMessages();
  const [text, setText] = useState('');
  const unit = row.declaredGrossWeight?.unit ?? '';
  const heldHere = held?.packageId === row.packageId ? held : null;
  const isTurnedOff = held !== null && heldHere === null;
  const submit = async () => {
    if (await onWeigh(row, text, null)) setText('');
  };
  return (
    <form
      className="lq-row-actions"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Input
        aria-label={t('purchasing.packages.weigh.label', { code: row.packageCode })}
        value={heldHere?.grossWeight.value ?? text}
        readOnly={heldHere !== null}
        disabled={isTurnedOff}
        onChange={setText}
      />
      <span>{unitSymbol(unit)}</span>
      <Button size="small" disabled={isTurnedOff} onClick={() => void submit()}>
        {t('purchasing.packages.weigh.save')}
      </Button>
    </form>
  );
}

/** A weight beyond tolerance with no reason asks for one; choosing it weighs again with it. */
function ReasonCell(
  props: WeighProps & { editable: boolean; reasons: PackageWeightReasons['rows'] },
) {
  const t = useMessages();
  const { row, reasons } = props;
  const { weighing } = row;
  if (!props.editable || weighing === null || weighing.reason !== null || !isBeyondTolerance(row)) {
    return textOrDash(weighing?.reason?.label);
  }
  return (
    <Select
      aria-label={t('purchasing.packages.reason.label', { code: row.packageCode })}
      disabled={props.held !== null}
      options={reasons.map((reason) => ({ value: reason.code, label: reason.label }))}
      onChange={(code) => void props.onWeigh(row, weighing.grossWeight.value, code)}
    />
  );
}

export interface PackageWeightRowProps extends WeighProps {
  /** False once the receipt is confirmed: its weights are shown and no longer taken. */
  editable: boolean;
  highlighted: boolean;
  /** Changes on each scan: a highlighted row takes focus in its weight box again. */
  focusSignal: number;
  reasons: PackageWeightReasons['rows'];
  failure: string | null;
  flagging: FlagPackageIssue;
  /** The id of the line that says why no package can be flagged; undefined when one can. */
  flagTurnedOffNoteId: string | undefined;
}

/** One declared package: its weights, the difference, the result, the reason given and the issues flagged on it. */
export function PackageWeightRow(props: PackageWeightRowProps) {
  const t = useMessages();
  const { row, highlighted } = props;
  const rowRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (highlighted) rowRef.current?.querySelector('input')?.focus();
  }, [highlighted, props.focusSignal]);
  const status = weightStatusOf(row);
  const { weighing } = row;
  const canWeigh = props.editable && row.declaredGrossWeight !== null;
  return (
    <tr
      ref={rowRef}
      aria-current={highlighted || undefined}
      style={highlighted ? { background: 'var(--lq-primary-soft)' } : undefined}
    >
      <td>
        <strong>{row.label}</strong>
        <div className="lq-qty">{row.packageCode}</div>
      </td>
      <td>{textOrDash(row.lotCode)}</td>
      <td className="lq-qty">{quantityText(row.quantity)}</td>
      <td className="lq-qty">{quantityText(row.declaredGrossWeight)}</td>
      <td className="lq-qty">
        {quantityText(weighing?.grossWeight ?? null)}
        {canWeigh ? <WeightEntry row={row} held={props.held} onWeigh={props.onWeigh} /> : null}
        {props.failure ? (
          <p className="lq-field-error" role="alert">
            {props.failure}
          </p>
        ) : null}
      </td>
      <td className="lq-qty">{weighing === null ? textOrDash(null) : differenceText(weighing)}</td>
      <td>
        <StatusChip tone={statusTones[status]} dot>
          {t(statusWords[status])}
        </StatusChip>
      </td>
      <td>
        <ReasonCell {...props} />
      </td>
      <td>
        <PackageIssueList
          row={row}
          editable={props.editable}
          turnedOffNoteId={props.flagTurnedOffNoteId}
          flagging={props.flagging}
        />
      </td>
    </tr>
  );
}
