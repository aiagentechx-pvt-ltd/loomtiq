import type { ReceivedPackages } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { quantityText, StatusChip, textOrDash, unitSymbol, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

export type ReceivedPackageRow = ReceivedPackages['rows'][number];

export type PackageWeightStatus = 'within' | 'over' | 'under' | 'not_checked' | 'not_weighed';

const statusTones = {
  within: 'success',
  over: 'warning',
  under: 'warning',
  not_checked: 'neutral',
  not_weighed: 'neutral',
} as const satisfies Record<PackageWeightStatus, ChipTone>;

const statusWords = {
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

function signed(value: string): string {
  if (value.startsWith('-')) return `${MINUS}${value.slice(1)}`;
  return compareDecimal(value, '0') > 0 ? `+${value}` : value;
}

/** For example `−0.8 kg (−2.6%)`, the format of the confirm screen's weight row. */
function differenceText(weighing: NonNullable<ReceivedPackageRow['weighing']>): string {
  if (weighing.difference === null || weighing.differencePercent === null) {
    return textOrDash(null);
  }
  const amount = `${signed(weighing.difference.value)} ${unitSymbol(weighing.difference.unit)}`;
  return `${amount} (${signed(weighing.differencePercent)}%)`;
}

/** One declared package: its weights, the difference, the result and the reason given. */
export function PackageWeightRow({ row }: { row: ReceivedPackageRow }) {
  const t = useMessages();
  const status = weightStatusOf(row);
  const { weighing } = row;
  return (
    <tr>
      <td>
        <strong>{row.label}</strong>
        <div className="lq-qty">{row.packageCode}</div>
      </td>
      <td>{textOrDash(row.lotCode)}</td>
      <td className="lq-qty">{quantityText(row.quantity)}</td>
      <td className="lq-qty">{quantityText(row.declaredGrossWeight)}</td>
      <td className="lq-qty">{quantityText(weighing?.grossWeight ?? null)}</td>
      <td className="lq-qty">{weighing === null ? textOrDash(null) : differenceText(weighing)}</td>
      <td>
        <StatusChip tone={statusTones[status]} dot>
          {t(statusWords[status])}
        </StatusChip>
      </td>
      <td>{textOrDash(weighing?.reason?.label)}</td>
    </tr>
  );
}
