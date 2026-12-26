import type { ProductionOrderOutput, ProductionOrderPackingUse } from '@loomtiq/contracts';
import {
  DataText,
  FieldCard,
  MessageText,
  PickRow,
  StepList,
  TextField,
  type Step,
} from '@loomtiq/mobile-ui';
import { quantityText, unitText } from '../lookup/quantity-text';
import { itemText } from '../lookup/unit-lines';
import { stockText } from '../production/order-stock';
import { QUANTITY_LENGTH } from '../production/order-task-screen';
import { packedOutputs, stepStates, withBulk, type PackWork, type PackedEntry } from './pack-steps';
import type { LastPacking } from './packing-task';

/** What packing used of the lot against what the recipe expects, for every report of the order so far. */
function PackingUse({ use }: { use: ProductionOrderPackingUse }) {
  if (use.kind === 'not_comparable') {
    return (
      <MessageText
        messageKey="production.pack.lossUnknown"
        values={{ attribute: use.attributeKey }}
      />
    );
  }
  return (
    <>
      <MessageText
        messageKey="production.pack.expected"
        values={{ quantity: quantityText(use.expected) }}
      />
      <MessageText
        messageKey="production.pack.loss"
        values={{ quantity: quantityText(use.loss) }}
      />
    </>
  );
}

/** One line for each packed item that was reported. */
function ReportedPieces({ command, work }: LastPacking['sent']) {
  const outputs = work.order === undefined ? [] : packedOutputs(work.order);
  return outputs.map(({ outputNo, item, variant }) => {
    const variantId = variant?.id ?? null;
    const line = command.lines.find(
      (packed) => packed.itemId === item.id && packed.variantId === variantId,
    );
    const quantity = line?.kind === 'packed' ? line.pieces[0]?.quantity : undefined;
    return (
      quantity !== undefined && (
        <MessageText
          key={outputNo}
          messageKey="production.pack.done"
          values={{ quantity: quantityText(quantity), item: itemText(item, variant) }}
        />
      )
    );
  });
}

/** What was packed last, with what the lot lost, shown above the next one. */
export function DoneCard({ last }: { last: LastPacking | undefined }) {
  if (last === undefined) return null;
  const { sent, result } = last;
  const lotId = sent.work.bulk?.lot?.id;
  const use = result?.packingUse.find(({ bulkLot }) => bulkLot?.id === lotId);
  return (
    <FieldCard tone={result === undefined ? 'warning' : 'ok'}>
      {result === undefined && <MessageText messageKey="floor.send.alreadySaved" />}
      <ReportedPieces {...sent} />
      {use !== undefined && <PackingUse use={use} />}
    </FieldCard>
  );
}

/** What the pieces are packed from and where they go, as far as it was scanned. */
export function ScannedCard({
  work,
  onChange,
}: {
  work: PackWork;
  onChange: (next: (now: PackWork) => PackWork) => void;
}) {
  const { bulk, bulkChoices, place } = work;
  const isChoosing = bulk === undefined && bulkChoices.length > 0;
  return (
    <>
      {isChoosing && (
        <FieldCard tone="warning">
          <MessageText messageKey="production.dispense.chooseStock" />
          {bulkChoices.map((stock) => (
            <PickRow
              key={stock.stockKeyId}
              text={stockText(stock)}
              onPress={() => onChange((now) => withBulk(now, [stock]))}
            />
          ))}
        </FieldCard>
      )}
      {bulk !== undefined && (
        <FieldCard tone="accent" labelKey="production.pack.from">
          <DataText text={stockText(bulk)} />
        </FieldCard>
      )}
      {place !== undefined && (
        <FieldCard tone="accent" labelKey="production.pack.to">
          <DataText text={place.path} />
        </FieldCard>
      )}
    </>
  );
}

export function StepsCard({ work }: { work: PackWork }) {
  const states = stepStates(work);
  const steps: Step[] = [
    { labelKey: 'production.dispense.scanOrder', state: states.scanOrder },
    { labelKey: 'production.pack.scanLot', state: states.scanLot },
    { labelKey: 'production.pack.scanPlace', state: states.scanPlace },
    { labelKey: 'production.pack.confirm', state: states.confirm },
  ];
  return (
    <FieldCard>
      <StepList steps={steps} />
    </FieldCard>
  );
}

interface OutputEntryProps {
  output: ProductionOrderOutput;
  entry: PackedEntry;
  /** The unit the lot is kept in. */
  usedUnit: string;
  isLocked: boolean;
  onEnter: (changed: Partial<PackedEntry>) => void;
}

/** One packed output: its pieces, and how much of the lot went into them. */
export function OutputEntry({ output, entry, usedUnit, isLocked, onEnter }: OutputEntryProps) {
  const { item, variant, expected } = output;
  if (isLocked && entry.pieces === '' && entry.used === '') return null;
  return (
    <FieldCard>
      <MessageText messageKey="production.pack.count" values={{ item: itemText(item, variant) }} />
      {isLocked ? (
        <DataText
          text={[
            quantityText({ value: entry.pieces, unit: expected.unit }),
            quantityText({ value: entry.used, unit: usedUnit }),
          ].join(' · ')}
        />
      ) : (
        <>
          <TextField
            labelKey="production.pack.pieces"
            text={entry.pieces}
            onChangeText={(pieces) => onEnter({ pieces })}
            limit={QUANTITY_LENGTH}
          />
          <MessageText
            messageKey="production.dispense.enterIn"
            values={{ unit: unitText(expected.unit) }}
            variant="support"
          />
          <TextField
            labelKey="production.pack.used"
            text={entry.used}
            onChangeText={(used) => onEnter({ used })}
            limit={QUANTITY_LENGTH}
          />
          <MessageText
            messageKey="production.dispense.enterIn"
            values={{ unit: unitText(usedUnit) }}
            variant="support"
          />
        </>
      )}
    </FieldCard>
  );
}
