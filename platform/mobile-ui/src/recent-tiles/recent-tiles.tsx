import { Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { chartSeriesColours } from '@loomtiq/tokens';
import { KitText } from '../kit-text/kit-text';
import { useMobileUi } from '../provider/mobile-ui-provider';

const COLUMNS = 3;
const TILE_GAP = 8;
const TILE_MIN_HEIGHT = 84;
const TILE_RADIUS = 14;
const TILE_PADDING_VERTICAL = 8;
const TILE_PADDING_HORIZONTAL = 4;
const BADGE_SIZE = 38;
const BADGE_FONT_SIZE = 14;
const NAME_FONT_SIZE = 14;
const HEADING_FONT_SIZE = 11;
const HEADING_SPACING = 0.77;
const REASON_FONT_SIZE = 13;

export interface RecentPerson {
  id: string;
  displayName: string;
  initials: string;
}

export interface RecentTilesProps {
  people: readonly RecentPerson[];
  /** Called with the id of the person whose tile is pressed. */
  onSelect: (id: string) => void;
  /** The small capitalised heading; with it the section is drawn even when there are no people. */
  headingKey?: MessageKey;
  /** Turns the section off and says why, under the heading and as its accessibility hint; no tiles are drawn. */
  offReasonKey?: MessageKey;
}

/** The same person always gets the same badge colour, worked out from the id so nothing is stored. */
function badgeColourFor(personId: string): string {
  const idNumber = [...personId].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  return chartSeriesColours.light[idNumber % chartSeriesColours.light.length];
}

function inRowsOfThree(people: readonly RecentPerson[]): (RecentPerson | null)[][] {
  const rows: (RecentPerson | null)[][] = [];
  for (let start = 0; start < people.length; start += COLUMNS) {
    const row: (RecentPerson | null)[] = people.slice(start, start + COLUMNS);
    while (row.length < COLUMNS) row.push(null);
    rows.push(row);
  }
  return rows;
}

interface RecentTileProps {
  person: RecentPerson;
  onSelect: (id: string) => void;
}

function RecentTile({ person, onSelect }: RecentTileProps) {
  const { colours } = useMobileUi();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={person.displayName}
      onPress={() => onSelect(person.id)}
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: TILE_MIN_HEIGHT,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        paddingVertical: TILE_PADDING_VERTICAL,
        paddingHorizontal: TILE_PADDING_HORIZONTAL,
        borderRadius: TILE_RADIUS,
        borderWidth: 1.5,
        borderColor: colours.border,
        backgroundColor: colours.surface,
      }}
    >
      <View
        style={{
          width: BADGE_SIZE,
          height: BADGE_SIZE,
          borderRadius: BADGE_SIZE / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: badgeColourFor(person.id),
        }}
      >
        <KitText style={{ fontSize: BADGE_FONT_SIZE, fontWeight: '900', color: colours.surface }}>
          {person.initials}
        </KitText>
      </View>
      <KitText
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{
          maxWidth: '100%',
          fontSize: NAME_FONT_SIZE,
          fontWeight: '900',
          color: colours.text,
        }}
      >
        {person.displayName}
      </KitText>
    </Pressable>
  );
}

function RecentHeading({ headingKey }: { headingKey: MessageKey }) {
  const { colours, t } = useMobileUi();
  return (
    <KitText
      accessibilityRole="header"
      style={{
        fontSize: HEADING_FONT_SIZE,
        fontWeight: '900',
        letterSpacing: HEADING_SPACING,
        textTransform: 'uppercase',
        color: colours.secondary,
      }}
    >
      {t(headingKey)}
    </KitText>
  );
}

function TurnedOffRecent({
  headingKey,
  reasonKey,
}: {
  headingKey?: MessageKey;
  reasonKey: MessageKey;
}) {
  const { colours, t } = useMobileUi();
  return (
    <View accessible accessibilityHint={t(reasonKey)} style={{ gap: TILE_GAP }}>
      {headingKey === undefined ? null : <RecentHeading headingKey={headingKey} />}
      <KitText
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ fontSize: REASON_FONT_SIZE, color: colours.secondary }}
      >
        {t(reasonKey)}
      </KitText>
    </View>
  );
}

/** "Recent on this device": an optional heading over a three-column grid of tiles, or, turned off, the heading and why. */
export function RecentTiles({ people, onSelect, headingKey, offReasonKey }: RecentTilesProps) {
  if (offReasonKey !== undefined) {
    return <TurnedOffRecent headingKey={headingKey} reasonKey={offReasonKey} />;
  }
  if (people.length === 0 && headingKey === undefined) return null;
  return (
    <View style={{ gap: TILE_GAP }}>
      {headingKey === undefined ? null : <RecentHeading headingKey={headingKey} />}
      {inRowsOfThree(people).map((row) => (
        <View
          key={row.map((person) => person?.id ?? 'empty').join('|')}
          style={{ flexDirection: 'row', gap: TILE_GAP }}
        >
          {row.map((person, column) =>
            person ? (
              <RecentTile key={person.id} person={person} onSelect={onSelect} />
            ) : (
              <View key={`empty-${column}`} style={{ flex: 1, minWidth: 0 }} />
            ),
          )}
        </View>
      ))}
    </View>
  );
}
