import { Fragment, type ReactNode } from 'react';
import type { GoodsReceiptDetail, ReceivedPackages } from '@loomtiq/contracts';
import {
  DataText,
  FieldCard,
  MessageText,
  ProgressBar,
  SplitRow,
  StatusTag,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import {
  namesShown,
  packagesNotKeptInUnits,
  supplierValuesText,
  type TypeProgress,
} from './receive-packages';

const NO_VALUE = '—';

/** Says before the first scan which packages are counted, not scanned onto pallets, so their scans are not recorded. */
export function NotKeptInUnitsNotice({ declared }: { declared: ReceivedPackages['rows'] }) {
  const { t } = useMobileUi();
  const notKept = packagesNotKeptInUnits(declared);
  if (notKept.length === 0) return null;
  const { names, more } = namesShown(notKept);
  const list = more > 0 ? `${names} ${t('floor.receive.notKeptMore', { count: more })}` : names;
  return (
    <MessageText
      messageKey="floor.receive.notKeptInUnits"
      values={{ names: list }}
      variant="support"
    />
  );
}

/**
 * Units received against packages declared, per package type, and below them the current pallet row.
 * The bar draws only where its own spoken text ("74 of 120") says what the written text says: it
 * stops at the declared count, so a type with more received than declared (or none declared) has
 * the written counts and the line "N more than declared" instead.
 */
export function ProgressCard({
  rows,
  children,
}: {
  rows: readonly TypeProgress[];
  children: ReactNode;
}) {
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
      {children}
    </FieldCard>
  );
}

/** A scanned code that is a declared package: the supplier's values, and the pallet it was recorded on once the server said so. */
export function PackageFoundCard({
  row,
  palletCode,
}: {
  row: ReceivedPackages['rows'][number];
  palletCode: string | undefined;
}) {
  const { t } = useMobileUi();
  return (
    <FieldCard tone="ok" labelKey="floor.receive.supplierValues">
      {palletCode === undefined ? (
        <DataText text={row.packageCode} />
      ) : (
        <MessageText
          messageKey="floor.receive.toPallet"
          values={{ code: row.packageCode, pallet: palletCode }}
        />
      )}
      <DataText
        text={supplierValuesText(row, (code) => t('floor.receive.lot', { code }))}
        size="small"
      />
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

/** The packages flagged on this delivery with the reason of each, the newest first. */
export function FlaggedPackagesCard({ issues }: { issues: GoodsReceiptDetail['packageIssues'] }) {
  if (issues.length === 0) return null;
  // The contract lists the issues oldest first.
  const newestFirst = [...issues].reverse();
  return (
    <FieldCard tone="warning">
      {newestFirst.map(({ issueId, packageCode, reason, photoFileIds }) => (
        <SplitRow
          key={issueId}
          left={
            <>
              <DataText text={packageCode} />
              <DataText text={reason.label} size="small" />
              {photoFileIds.length > 0 && (
                <MessageText
                  messageKey="floor.receive.flag.photoCount"
                  values={{ count: photoFileIds.length }}
                  variant="support"
                />
              )}
            </>
          }
          right={<StatusTag tone="amber" labelKey="floor.receive.flagged" />}
        />
      ))}
    </FieldCard>
  );
}

/** The mockup's variance and inspection cards, turned off with their reasons. */
export function TurnedOffSlots() {
  return (
    <>
      <FieldCard>
        <SplitRow
          left={<MessageText messageKey="floor.receive.varianceTitle" />}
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
    </>
  );
}
