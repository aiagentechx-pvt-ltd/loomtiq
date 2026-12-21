import { useRef } from 'react';
import type { RequestableItem } from '@loomtiq/contracts';
import {
  Button,
  InlineAlert,
  LookupSelect,
  ScanField,
  TextField,
  unitSymbol,
  type ScanFieldProps,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';
import {
  variantsOf,
  type ReceiveFormState,
  type ReceiveTypeKeys,
} from './use-receive-finished-goods';

interface RowProps {
  form: ReceiveFormState;
}

export interface ReceiptRowProps extends RowProps, Pick<ReceiveTypeKeys, 'groupTypeKey'> {
  findItems: (search: string) => Promise<readonly RequestableItem[]>;
  findPlaces: PlaceFinder;
}

/** The item search as a finder, so it keeps the chosen item listed and drops old options on a failure. */
function ItemField({ form, findItems }: RowProps & Pick<ReceiptRowProps, 'findItems'>) {
  const t = useMessages();
  const foundItems = useRef(new Map<string, RequestableItem>());
  const findItemOptions: PlaceFinder = async (search) => {
    // No text, no search: the list starts empty and the host is asked only once something is typed.
    const found = search === undefined ? [] : await findItems(search);
    found.forEach((item) => foundItems.current.set(item.itemId, item));
    return {
      rows: found.map((item) => ({ value: item.itemId, label: `${item.code} ${item.name}` })),
      nextPageToken: null,
    };
  };
  const items = usePlaceSearch(findItemOptions, form.draft.item?.itemId);
  return (
    <>
      {items.failed ? (
        <InlineAlert tone="error" title={t('inventory.finishedGoods.error.items')} />
      ) : null}
      <LookupSelect
        labelKey="inventory.finishedGoods.item"
        hint={t('inventory.finishedGoods.itemHint')}
        placeholder={t('inventory.finishedGoods.chooseItem')}
        name="itemId"
        value={form.draft.item?.itemId}
        options={[...items.options]}
        loading={items.loading}
        error={form.problems.item}
        disabled={form.isLocked}
        required
        onSearch={items.search}
        onChange={(itemId) => {
          form.change({
            item: foundItems.current.get(itemId),
            variantId: '',
            packageCode: '',
            groupCode: '',
            pendingPackage: '',
            pendingGroup: '',
          });
        }}
      />
    </>
  );
}

function VariantField({ form }: RowProps) {
  const t = useMessages();
  const variants = variantsOf(form.draft.item);
  if (variants.length === 0) {
    return null;
  }
  return (
    <LookupSelect
      labelKey="inventory.finishedGoods.variant"
      placeholder={t('inventory.finishedGoods.chooseVariant')}
      name="variantId"
      value={form.draft.variantId}
      options={variants.map((variant) => ({
        value: variant.id,
        label: `${variant.code} ${variant.label}`,
      }))}
      error={form.problems.variant}
      disabled={form.isLocked}
      required
      onChange={(variantId) => {
        form.change({ variantId });
      }}
    />
  );
}

function PlaceField({ form, findPlaces }: RowProps & Pick<ReceiptRowProps, 'findPlaces'>) {
  const t = useMessages();
  const places = usePlaceSearch(findPlaces, form.draft.placeId || undefined);
  return (
    <>
      {places.failed ? (
        <InlineAlert
          tone="error"
          title={t('inventory.putAway.placesFailed')}
          action={{ label: t('list.error.retry'), onClick: () => places.search('') }}
        />
      ) : null}
      <LookupSelect
        labelKey="inventory.finishedGoods.place"
        placeholder={t('inventory.finishedGoods.choosePlace')}
        name="toLocationId"
        value={form.draft.placeId}
        options={[...places.options]}
        loading={places.loading}
        error={form.problems.place}
        disabled={form.isLocked}
        required
        onSearch={places.search}
        hasMore={places.hasMore}
        onLoadMore={places.loadMore}
        onChange={(placeId) => {
          form.change({ placeId });
        }}
      />
    </>
  );
}

interface CodeScanProps {
  labelKey: ScanFieldProps['labelKey'];
  /** The code scanned, or an empty text before one is. */
  code: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (code: string) => void;
  /** Receives the text typed but not entered, and an empty text once there is none. */
  onPendingText: (text: string) => void;
}

/**
 * A code is scanned or typed with Enter, shown, and cleared with a button. A scan that arrives while
 * a code is shown replaces it; the scan box cannot carry an error, so the error shows below it.
 */
function CodeScan(props: CodeScanProps) {
  const { labelKey, code, error, disabled, onChange, onPendingText } = props;
  const t = useMessages();
  return (
    <div>
      <ScanField
        labelKey={labelKey}
        disabled={disabled}
        autoFocus={false}
        onScan={onChange}
        onPendingText={onPendingText}
      />
      {code === '' ? null : (
        <p>
          {t('inventory.finishedGoods.scanned', { code })}
          <Button
            kind="link"
            disabled={disabled}
            aria-label={t('inventory.finishedGoods.clearCode', { name: t(labelKey) })}
            onClick={() => {
              onChange('');
            }}
          >
            {t('inventory.finishedGoods.clear')}
          </Button>
        </p>
      )}
      {error === undefined ? null : (
        <p className="lq-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The handling unit the goods are packed in, and the unit that holds it when the edition has one. */
function UnitFields({ form, groupTypeKey }: RowProps & Pick<ReceiveTypeKeys, 'groupTypeKey'>) {
  const { item, packageCode, groupCode } = form.draft;
  if (!item?.handlingUnitTracked) {
    return null;
  }
  return (
    <>
      <CodeScan
        labelKey="inventory.finishedGoods.package"
        code={packageCode}
        error={form.problems.package}
        disabled={form.isLocked}
        onChange={(code) => {
          form.change({ packageCode: code });
        }}
        onPendingText={(text) => {
          form.change({ pendingPackage: text });
        }}
      />
      {groupTypeKey === null ? null : (
        <CodeScan
          labelKey="inventory.finishedGoods.group"
          code={groupCode}
          error={form.problems.group}
          disabled={form.isLocked}
          onChange={(code) => {
            form.change({ groupCode: code });
          }}
          onPendingText={(text) => {
            form.change({ pendingGroup: text });
          }}
        />
      )}
    </>
  );
}

/** The goods received: the item, its variant, the quantity, the place and, for a tracked item, the unit. */
export function ReceiptRow({ form, findItems, findPlaces, groupTypeKey }: ReceiptRowProps) {
  const { item, quantity } = form.draft;
  return (
    <>
      <ItemField form={form} findItems={findItems} />
      <VariantField form={form} />
      <TextField
        labelKey="inventory.finishedGoods.quantity"
        name="quantity"
        inputMode="decimal"
        suffix={item === undefined ? undefined : unitSymbol(item.baseUnit)}
        value={quantity}
        error={form.problems.quantity}
        disabled={form.isLocked}
        required
        onChange={(typed) => {
          form.change({ quantity: typed });
        }}
      />
      <PlaceField form={form} findPlaces={findPlaces} />
      {/* A new item starts with empty scan boxes: text typed for the item before is not its code. */}
      <UnitFields key={item?.itemId} form={form} groupTypeKey={groupTypeKey} />
    </>
  );
}
