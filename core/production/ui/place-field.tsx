import { InlineAlert, LookupSelect } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { PlaceRef } from './order-draft';
import { useTypedSearch } from './use-item-search';

/** The active production places of the branch whose code holds the text. */
export type FindPlaces = (search: string) => Promise<readonly PlaceRef[]>;

export interface PlaceFieldProps {
  place: PlaceRef | null;
  findPlaces: FindPlaces;
  problem: string | undefined;
  onChange: (place: PlaceRef) => void;
}

/** The place where the order is made, found by typing its code. */
export function PlaceField({ place, findPlaces, problem, onChange }: PlaceFieldProps) {
  const t = useMessages();
  const { kind, items: found, search } = useTypedSearch(findPlaces);
  const isListed = found.some(({ id }) => id === place?.id);
  // Last, because Enter takes the first option and must take a match.
  const listed = place === null || isListed ? found : [...found, place];
  return (
    <div>
      <LookupSelect
        labelKey="production.orderForm.place"
        name="productionPlaceId"
        required
        value={place?.id}
        loading={kind === 'loading'}
        options={listed.map(({ id, code }) => ({ value: id, label: code }))}
        error={problem}
        onSearch={search}
        onChange={(placeId) => {
          const chosen = listed.find(({ id }) => id === placeId);
          if (chosen !== undefined) {
            onChange(chosen);
          }
        }}
      />
      {kind === 'failed' ? (
        <InlineAlert tone="error" title={t('production.orderForm.error.places')} />
      ) : null}
    </div>
  );
}
