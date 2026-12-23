import type { FloorDevice } from '@loomtiq/mobile-kit';
import { RecentTiles } from '@loomtiq/mobile-ui';

type RecentFloorPerson = FloorDevice['recent'][number];

export interface RecentPeopleProps {
  /** Newest first, already cut to the number the policy allows; empty when the policy shows nobody. */
  people: readonly RecentFloorPerson[];
  /** Turns the tiles off with their reason. */
  passwordPageOpen: boolean;
  onPerson: (person: RecentFloorPerson) => void;
}

/** The people who signed in on this device lately, kept by the service and never on the device. */
export function RecentPeople({ people, passwordPageOpen, onPerson }: RecentPeopleProps) {
  if (people.length === 0) {
    return null;
  }
  const selectPerson = (userId: string) => {
    const person = people.find((recentPerson) => recentPerson.userId === userId);
    if (person !== undefined) {
      onPerson(person);
    }
  };
  return (
    <RecentTiles
      headingKey="floor.recent.title"
      offReasonKey={passwordPageOpen ? 'floor.signIn.off.recent' : undefined}
      people={people.map(({ userId, displayName, initials }) => ({
        id: userId,
        displayName,
        initials,
      }))}
      onSelect={selectPerson}
    />
  );
}
