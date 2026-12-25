import type { LocationRow } from '@loomtiq/contracts';
import {
  ActionBar,
  Button,
  InlineAlert,
  LoadingState,
  LookupSelect,
  quantityText,
  ScanField,
  SectionCard,
  TextField,
  useLoaded,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { DispatchLooseTable } from './dispatch-loose-table';
import { DispatchUnitsTable } from './dispatch-units-table';
import {
  unitCodesOf,
  useCreateDispatch,
  type CreateDispatchOptions,
  type HeaderField,
} from './use-create-dispatch';

const formCrumbs: Crumb[] = [
  { labelKey: 'nav.inventory' },
  { labelKey: 'shipping.title' },
  { labelKey: 'shipping.form.title' },
];

export interface DispatchFormProps extends CreateDispatchOptions {
  /** The places stock can leave from. Keep the function the same between renders. */
  loadPlaces: () => Promise<LocationRow[]>;
}

type FormState = ReturnType<typeof useCreateDispatch>;

function HeaderFields({ state }: { state: FormState }) {
  const t = useMessages();
  const { header, notice, isLocked, changeHeader } = state;
  const field = (name: Exclude<HeaderField, 'placeId'>) => ({
    name,
    value: header[name],
    disabled: isLocked,
    error: notice.fields[name],
    onChange: (value: string) => {
      changeHeader({ [name]: value });
    },
  });
  return (
    <SectionCard title={t('shipping.form.header')}>
      <div className="lq-form-grid">
        <TextField labelKey="shipping.form.vehicle" required {...field('vehicleRef')} />
        <TextField labelKey="shipping.form.driver" required {...field('driverName')} />
        <TextField labelKey="shipping.form.seal" optional {...field('sealRef')} />
        <TextField labelKey="shipping.form.customer" required {...field('customerName')} />
        <TextField labelKey="shipping.form.reference" required {...field('customerReference')} />
        <TextField labelKey="shipping.form.destination" optional {...field('destination')} />
        <TextField labelKey="shipping.form.deliveryNote" optional {...field('deliveryNoteRef')} />
      </div>
    </SectionCard>
  );
}

function PlaceSelect({ state, loadPlaces }: StockCardProps) {
  const t = useMessages();
  const places = useLoaded(loadPlaces);
  const placeOptions = places.kind === 'ready' ? places.value : [];
  return (
    <>
      {places.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('shipping.form.error.places')} />
      ) : null}
      <LookupSelect
        labelKey="shipping.form.place"
        name="placeId"
        value={state.header.placeId}
        loading={places.kind === 'loading'}
        disabled={state.isLocked}
        options={placeOptions.map((place) => ({
          value: place.id,
          label: `${place.code} ${place.name}`,
        }))}
        onChange={(placeId) => {
          state.changeHeader({ placeId });
        }}
      />
    </>
  );
}

function LooseStock({ state }: { state: FormState }) {
  const t = useMessages();
  const { notice, isLocked, lines } = state;
  const unitCodes = unitCodesOf(lines.stock.kind === 'ready' ? lines.stock.value : []);
  return (
    <>
      {lines.stock.kind === 'failed' ? (
        <InlineAlert tone="error" title={t('shipping.form.error.stock')} />
      ) : null}
      {lines.order.isLoading ? <LoadingState /> : null}
      {lines.loose.length === 0 || lines.order.isLoading ? null : (
        <DispatchLooseTable
          rows={lines.loose}
          pickFacts={lines.order.facts}
          typedOf={(row) => lines.typed[row.stockKeyId] ?? ''}
          problemOf={lines.problemOf}
          refused={notice.lines}
          isLocked={isLocked}
          onTake={lines.take}
        />
      )}
      {unitCodes.length === 0 ? null : (
        <p className="lq-field-hint">
          {t('shipping.form.loose.inUnits', { codes: unitCodes.join(', ') })}
        </p>
      )}
    </>
  );
}

interface StockCardProps {
  state: FormState;
  loadPlaces: () => Promise<LocationRow[]>;
}

function StockCard({ state, loadPlaces }: StockCardProps) {
  const t = useMessages();
  const { notice, isLocked, lines } = state;
  return (
    <SectionCard title={t('shipping.form.stock')}>
      <PlaceSelect state={state} loadPlaces={loadPlaces} />
      {lines.order.hasFailed || lines.hasUnitOrderFailed ? (
        <InlineAlert tone="warning" title={t('shipping.form.error.order')} />
      ) : null}
      <SectionCard variant="inset" title={t('shipping.form.stock.units')}>
        <ScanField
          labelKey="shipping.form.unit.scan"
          autoFocus={false}
          disabled={isLocked}
          onScan={(code) => void lines.scan(code)}
          onPendingText={lines.setPendingScan}
        />
        {lines.scanNote === null ? null : <InlineAlert tone="error" title={lines.scanNote} />}
        {lines.units.length === 0 ? null : (
          <DispatchUnitsTable
            units={lines.units}
            pickFacts={lines.unitFacts}
            refused={notice.lines}
            isLocked={isLocked}
            onRemove={lines.removeUnit}
          />
        )}
      </SectionCard>
      <SectionCard variant="inset" title={t('shipping.form.stock.loose')}>
        <LooseStock state={state} />
      </SectionCard>
    </SectionCard>
  );
}

function Totals({ state }: { state: FormState }) {
  const t = useMessages();
  const { units, pieces } = state.lines;
  return (
    <p>
      {t('shipping.form.totals.units', { count: units.length })}
      {' · '}
      {t('shipping.form.totals.pieces', {
        quantity: pieces.length === 0 ? '0' : pieces.map(quantityText).join(', '),
      })}
    </p>
  );
}

/** The dispatch clerk's form: customer and vehicle, units by scan, loose stock by quantity. */
export function DispatchForm({ loadPlaces, ...options }: DispatchFormProps) {
  const t = useMessages();
  const state = useCreateDispatch(options);
  return (
    <PageFrame
      crumbs={formCrumbs}
      titleKey="shipping.form.title"
      subtitle={t('shipping.form.subtitle')}
    >
      <HeaderFields state={state} />
      <StockCard state={state} loadPlaces={loadPlaces} />
      {state.notice.failure === null ? null : (
        <InlineAlert tone="error" title={state.notice.failure} />
      )}
      <ActionBar start={<Totals state={state} />}>
        <Button primary busy={state.isBusy} onClick={() => void state.submit()}>
          {t('shipping.form.submit')}
        </Button>
      </ActionBar>
    </PageFrame>
  );
}
