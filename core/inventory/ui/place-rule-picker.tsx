import { useRef, useState } from 'react';
import type { PlaceRuleView } from '@loomtiq/contracts';
import { InlineAlert, Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { firstRuleOf, type PlaceReads, type PlaceRuleDraft } from './place-rule-draft';
import { usePlaceSearch } from './use-place-search';

/** Opens a place on its own rule, or on its first one once what applies to it now is read. Only the place picked last opens. */
function useOpenRule(
  readRack: PlaceReads['readRack'],
  rules: readonly PlaceRuleView[],
  onEdit: (rule: PlaceRuleDraft) => void,
) {
  const [isReading, setIsReading] = useState(false);
  const [unreadPlace, setUnreadPlace] = useState<SelectOption<string> | null>(null);
  const latestRead = useRef(0);

  async function openRuleOf(place: SelectOption<string>) {
    latestRead.current += 1;
    const read = latestRead.current;
    setUnreadPlace(null);
    setIsReading(false);
    const ownRule = rules.find((rule) => rule.locationId === place.value);
    if (ownRule !== undefined) {
      onEdit(ownRule);
      return;
    }
    setIsReading(true);
    try {
      const firstRule = await firstRuleOf(place, readRack);
      if (read === latestRead.current) {
        setIsReading(false);
        onEdit(firstRule);
      }
    } catch {
      if (read === latestRead.current) {
        setIsReading(false);
        setUnreadPlace(place);
      }
    }
  }

  return { isReading, unreadPlace, openRuleOf };
}

/** Finds any place, with a rule or not, to set its zone and capacity. It keeps no choice. */
export function PlaceRulePicker({
  reads,
  rules,
  onEdit,
}: {
  reads: PlaceReads;
  rules: readonly PlaceRuleView[];
  onEdit: (rule: PlaceRuleDraft) => void;
}) {
  const t = useMessages();
  const places = usePlaceSearch(reads.findPlaces, undefined);
  const { isReading, unreadPlace, openRuleOf } = useOpenRule(reads.readRack, rules, onEdit);

  return (
    <>
      {places.failed ? (
        <InlineAlert
          tone="error"
          title={t('inventory.putAway.placesFailed')}
          action={{ label: t('list.error.retry'), onClick: () => places.search('') }}
        />
      ) : null}
      {unreadPlace === null ? null : (
        <InlineAlert
          tone="error"
          title={t('inventory.placeRules.error.place', { place: unreadPlace.label })}
          action={{ label: t('list.error.retry'), onClick: () => void openRuleOf(unreadPlace) }}
        />
      )}
      <Select
        aria-label={t('inventory.placeRules.picker')}
        placeholder={t('inventory.placeRules.picker.placeholder')}
        variant="filled"
        options={places.options}
        loading={places.loading || isReading}
        hasMore={places.hasMore}
        onSearch={places.search}
        onLoadMore={places.loadMore}
        onChange={(placeId) => {
          const place = places.options.find((option) => option.value === placeId);
          if (place) {
            void openRuleOf(place);
          }
        }}
      />
    </>
  );
}
