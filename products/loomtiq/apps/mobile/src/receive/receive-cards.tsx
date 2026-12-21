import { Fragment } from 'react';
import type { ReceivedPackages } from '@loomtiq/contracts';
import {
  ButtonRow,
  DataText,
  FieldButton,
  FieldCard,
  MessageText,
  ProgressBar,
  SplitRow,
  StatusTag,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { supplierValuesText, type TypeProgress } from './receive-packages';

const NO_VALUE = '—';

/**
 * Units received against packages declared, per package type, and the current pallet (turned off).
 * The bar draws only where its own spoken text ("74 of 120") says what the written text says: it
 * stops at the declared count, so a type with more received than declared (or none declared) has
 * the written counts and the line "N more than declared" instead.
 */
export function ProgressCard({ rows }: { rows: readonly TypeProgress[] }) {
  return (
    <FieldCard>
      {rows.length === 0 && <MessageText messageKey="floor.receive.noDeclared" />}
      {rows.map(({ typeKey, label, received, declared }) => (
        <Fragment key={typeKey}>
          <SplitRow
            left={<MessageText messageKey="floor.receive.scanned" values={{ type: label }} />}
            right={<DataText text={`${received} / ${declared}`} />}
          />
          {received > declared ? (
            <MessageText
              messageKey="floor.receive.moreThanDeclared"
              values={{ count: received - declared }}
              variant="support"
            />
          ) : (
            <ProgressBar done={received} total={declared} />
          )}
        </Fragment>
      ))}
      <SplitRow
        left={<MessageText messageKey="floor.receive.currentPallet" />}
        right={<DataText text={NO_VALUE} />}
      />
      <MessageText messageKey="floor.receive.off.recording" variant="support" />
    </FieldCard>
  );
}

/** A scanned code that is a declared package: the supplier's values, and where it goes (turned off). */
export function PackageFoundCard({ row }: { row: ReceivedPackages['rows'][number] }) {
  const { t } = useMobileUi();
  return (
    <FieldCard tone="ok" labelKey="floor.receive.supplierValues">
      <DataText text={row.packageCode} />
      <DataText
        text={supplierValuesText(row, (code) => t('floor.receive.lot', { code }))}
        size="small"
      />
      <MessageText messageKey="floor.receive.toPallet" />
      <MessageText messageKey="floor.receive.off.recording" variant="support" />
    </FieldCard>
  );
}

export function NotOnDeliveryCard({ code }: { code: string }) {
  return (
    <FieldCard tone="error">
      <MessageText messageKey="floor.receive.notOnDelivery" values={{ code }} />
    </FieldCard>
  );
}

/** The mockup's variance and inspection cards and its two buttons, all turned off with their reasons. */
export function TurnedOffSlots() {
  return (
    <>
      <FieldCard>
        <SplitRow
          left={<MessageText messageKey="floor.receive.goesToReview" />}
          right={<StatusTag tone="neutral" labelKey="floor.receive.flagged" />}
        />
        <MessageText messageKey="floor.receive.off.varianceRule" variant="support" />
      </FieldCard>
      <FieldCard>
        <SplitRow
          left={<DataText text={NO_VALUE} />}
          right={<StatusTag tone="violet" labelKey="floor.receive.inspectionPick" />}
        />
        <MessageText messageKey="floor.receive.off.sampling" variant="support" />
      </FieldCard>
      <ButtonRow>
        <FieldButton
          labelKey="floor.receive.flagIssue"
          offReasonKey="floor.receive.off.recording"
        />
        <FieldButton
          labelKey="floor.receive.closePallet"
          offReasonKey="floor.receive.off.recording"
        />
      </ButtonRow>
    </>
  );
}
