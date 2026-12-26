import type { ProductionOrderPosting } from '@loomtiq/contracts';
import { Button, quantityText, StatusChip } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { catalogueText, type Translate } from './refusal-words';
import { TitledTable } from './titled-table';

interface PostingRowProps {
  posting: ProductionOrderPosting;
  /** Absent when the person may not reverse a movement of this order. */
  onReverse?: (posting: ProductionOrderPosting) => void;
}

/** Where stock comes from when it is made, and goes when it is used, is no place a person knows by code. */
const placeText = (code: string, t: Translate) =>
  catalogueText(`production.order.posting.place.${code}`, code, t);

/** What one movement moved: how much of which lot, from where to where. */
function MovedLines({ lines }: Pick<ProductionOrderPosting, 'lines'>) {
  const t = useMessages();
  return lines.map(({ lineId, item, variant, lot, handlingUnit, from, to, baseQuantity }) => (
    <div key={lineId}>
      {t('production.order.posting.line', {
        quantity: quantityText(baseQuantity),
        stock: [itemText(item, variant), lot?.code, handlingUnit?.code].filter(Boolean).join(', '),
        from: placeText(from.code, t),
        to: placeText(to.code, t),
      })}
    </div>
  ));
}

function PostingRow({ posting, onReverse }: PostingRowProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const { movementType, reversedBy, reversalOf } = posting;
  const canBeReversed = reversedBy === null && reversalOf === null;
  return (
    <tr>
      <td>
        {catalogueText(`production.order.posting.kind.${movementType}`, movementType, t)}
        {reversedBy === null ? null : (
          <>
            {' '}
            <StatusChip tone="neutral">{t('production.order.posting.reversed')}</StatusChip>
          </>
        )}
      </td>
      <td>
        <MovedLines lines={posting.lines} />
      </td>
      <td>{posting.postedBy.name}</td>
      <td>{clock.formatDateTime(posting.postedAt)}</td>
      {onReverse === undefined ? null : (
        <td>
          {canBeReversed ? (
            <Button
              onClick={() => {
                onReverse(posting);
              }}
            >
              {t('production.order.reverse')}
            </Button>
          ) : null}
        </td>
      )}
    </tr>
  );
}

export interface PostingTableProps extends Pick<PostingRowProps, 'onReverse'> {
  postings: readonly ProductionOrderPosting[];
}

/** The stock movements that name the order, oldest first. */
export function PostingTable({ postings, onReverse }: PostingTableProps) {
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.order.postings')}
      headings={
        <>
          <th scope="col">{t('production.order.posting.kind')}</th>
          <th scope="col">{t('production.order.posting.moved')}</th>
          <th scope="col">{t('production.order.history.who')}</th>
          <th scope="col">{t('production.order.history.when')}</th>
          {onReverse === undefined ? null : (
            <th scope="col">{t('production.order.posting.correct')}</th>
          )}
        </>
      }
    >
      {postings.map((posting) => (
        <PostingRow key={posting.movementId} posting={posting} onReverse={onReverse} />
      ))}
    </TitledTable>
  );
}
