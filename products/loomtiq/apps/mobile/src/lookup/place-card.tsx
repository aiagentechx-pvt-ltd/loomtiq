import { useState, type ReactNode } from 'react';
import type { StockLine } from '@loomtiq/contracts';
import { BigReadout, DataText, FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import type { AppRoute, ScreenProps } from '../navigation/routes';
import { StockLinesCard, StockTotals, useStock } from './stock-lines-card';
import { itemText, textParts } from './unit-lines';

type PlaceRoute = Extract<AppRoute, { locationId: string }>;
type VariantRoute = Extract<AppRoute, { variantId: string }>;
type LotRoute = Extract<AppRoute, { lotId: string }>;

interface ReferenceProps<Route> {
  route: Route;
  /** The scan round the card belongs to: a scan of the same thing again reads its stock again. */
  round: number;
  onPick: (route: AppRoute) => void;
}

/** The card every scanned reference starts with: its code, and the line under it that says what it is. */
function ReferenceCard({ code, children }: { code: string; children?: ReactNode }) {
  return (
    <FieldCard>
      <BigReadout text={code} />
      {children}
    </FieldCard>
  );
}

/** Stock in a place: the item, variant and lot of each line, and the unit it is in. */
function placeLineParts({ item, variant, lot, handlingUnit }: StockLine): string[] {
  return textParts(itemText(item, variant), lot?.code, handlingUnit?.code);
}

/** Stock of a variant: its lot, the place it lies in and the unit it is in. */
function variantLineParts({ lot, location, handlingUnit }: StockLine): string[] {
  return textParts(lot?.code, location.code, handlingUnit?.code);
}

/** Stock of a lot: the place it lies in and the unit it is in, and its variant. */
function lotLineParts({ variant, location, handlingUnit }: StockLine): string[] {
  return textParts(location.code, variant?.label, handlingUnit?.code);
}

/** A scanned place: its path and the stock lines directly in it. */
function PlaceCard({ route, round, onPick }: ReferenceProps<PlaceRoute>) {
  const stock = useStock({ locationId: route.locationId }, round);
  return (
    <>
      <ReferenceCard code={route.code} />
      <StockLinesCard
        stock={stock}
        describe={placeLineParts}
        emptyKey="floor.lookup.stockEmptyPlace"
        onPick={onPick}
      />
    </>
  );
}

/** A scanned item variant: its code, the item with the variant's label, and the stock lines of that variant. */
function VariantCard({ route, round, onPick }: ReferenceProps<VariantRoute>) {
  const stock = useStock({ variantId: route.variantId }, round);
  const variant = stock.kind === 'ready' ? (stock.value.rows[0]?.variant ?? null) : null;
  return (
    <>
      <ReferenceCard code={route.code}>
        <DataText text={itemText(route.item, variant)} />
      </ReferenceCard>
      <StockLinesCard
        stock={stock}
        describe={variantLineParts}
        emptyKey="floor.lookup.stockEmpty"
        onPick={onPick}
      />
    </>
  );
}

/** A scanned lot: its code and item, its stock lines with the place of each, and what they add up to. */
function LotCard({ route, round, onPick }: ReferenceProps<LotRoute>) {
  const [retries, setRetries] = useState(0);
  const stock = useStock({ lotId: route.lotId }, round + retries);
  return (
    <>
      <ReferenceCard code={route.code}>
        <DataText text={itemText(route.item, null)} />
      </ReferenceCard>
      <StockTotals stock={stock} />
      <StockLinesCard
        stock={stock}
        describe={lotLineParts}
        emptyKey="floor.lookup.stockEmptyLot"
        onPick={onPick}
      />
      {stock.kind === 'failed' && (
        <FieldButton
          labelKey="floor.receive.tryAgain"
          onPress={() => setRetries((before) => before + 1)}
        />
      )}
    </>
  );
}

/** What a route that names no unit shows: the card of its place, variant or lot, or the scan hint. */
export function ReferenceView({
  route,
  round,
  onPick,
}: {
  route: ScreenProps['route'];
  round: number;
  onPick: (route: AppRoute) => void;
}) {
  if ('locationId' in route) return <PlaceCard route={route} round={round} onPick={onPick} />;
  if ('variantId' in route) return <VariantCard route={route} round={round} onPick={onPick} />;
  if ('lotId' in route) return <LotCard route={route} round={round} onPick={onPick} />;
  return (
    <FieldCard>
      <MessageText messageKey="floor.lookup.hint" />
    </FieldCard>
  );
}
