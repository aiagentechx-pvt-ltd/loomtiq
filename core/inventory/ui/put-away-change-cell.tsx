import { useRef } from 'react';
import { Button, InlineAlert, Select, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { usePlaceSearch, type PlaceFinder } from './use-place-search';

/** The place a row was given with Change: its id for the command, its code for the screen. */
export interface ChosenPlace {
  id: string;
  code: string;
}

interface PlacePickerProps {
  rowName: string;
  chosen: ChosenPlace | undefined;
  findPlaces: PlaceFinder;
  onChoose: (place: ChosenPlace) => void;
}

/** A place is found by typing part of its code, and more are loaded on request. */
function PlacePicker({ rowName, chosen, findPlaces, onChoose }: PlacePickerProps) {
  const t = useMessages();
  const places = usePlaceSearch(findPlaces, chosen?.id);
  // A picker opened again starts with no memory of the place, so the chosen one is listed by its
  // code and the select never shows its id.
  const isChosenListed = places.options.some((place) => place.value === chosen?.id);
  const options =
    chosen && !isChosenListed
      ? [{ value: chosen.id, label: chosen.code }, ...places.options]
      : places.options;
  return (
    <>
      {places.failed ? (
        <InlineAlert
          tone="error"
          title={t('inventory.putAway.placesFailed')}
          action={{ label: t('list.error.retry'), onClick: () => places.search('') }}
        />
      ) : null}
      <Select
        aria-label={t('inventory.putAway.destination', { name: rowName })}
        placeholder={t('inventory.putAway.chooseDestination')}
        value={chosen?.id}
        options={options}
        loading={places.loading}
        hasMore={places.hasMore}
        onSearch={places.search}
        onLoadMore={places.loadMore}
        onChange={(placeId) => {
          const option = options.find((place) => place.value === placeId);
          if (option) {
            onChoose({ id: placeId, code: option.label });
          }
        }}
      />
    </>
  );
}

export interface PutAwayChangeCellProps {
  /** Names the row for the button and the picker. */
  rowName: string;
  chosen: ChosenPlace | undefined;
  /** The place cannot change now; an open picker is closed. */
  isLocked: boolean;
  findPlaces: PlaceFinder;
  /** The picker is open. Only one row's picker is open at a time, so the table owns this. */
  isOpen: boolean;
  onToggle: () => void;
  onChoose: (place: ChosenPlace) => void;
}

/**
 * The Change column of a row that can be put away: Change opens the place picker in the row, and
 * choosing a place closes it and gives the focus back to Change. Places are read only while the
 * picker is open, so a long queue does not read them once per row.
 */
export function PutAwayChangeCell({
  rowName,
  chosen,
  isLocked,
  findPlaces,
  isOpen,
  onToggle,
  onChoose,
}: PutAwayChangeCellProps) {
  const t = useMessages();
  const anchor = useRef<HTMLDivElement>(null);
  return (
    <div ref={anchor}>
      <Stack gap="small">
        <Button
          size="small"
          aria-label={t('inventory.putAway.change', { name: rowName })}
          disabled={isLocked}
          onClick={onToggle}
        >
          {t('inventory.putAway.changeLabel')}
        </Button>
        {isOpen && !isLocked ? (
          <PlacePicker
            rowName={rowName}
            chosen={chosen}
            findPlaces={findPlaces}
            onChoose={(place) => {
              onChoose(place);
              anchor.current?.querySelector('button')?.focus();
            }}
          />
        ) : null}
      </Stack>
    </div>
  );
}
