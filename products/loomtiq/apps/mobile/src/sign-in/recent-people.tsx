import type { FloorDevice } from '@loomtiq/mobile-kit';
import { RecentTiles } from '@loomtiq/mobile-ui';

type RecentEntry = FloorDevice['recent'][number];

export interface RecentPeopleProps {
  /** Newest first, already cut to the number the policy allows; empty when the policy shows nobody. */
  people: readonly RecentEntry[];
  onPerson: (person: RecentEntry) => void;
}

/** The people who signed in on this device lately, kept by the service and never on the device. */
export function RecentPeople({ people, onPerson }: RecentPeopleProps) {
  if (people.length === 0) {
    return null;
  }
  const selectPerson = (userId: string) => {
    const person = people.find((entry) => entry.userId === userId);
    if (person !== undefined) {
      onPerson(person);
    }
  };
  return (
    <RecentTiles
      headingKey="floor.recent.title"
      people={people.map(({ userId, displayName, initials }) => ({
        id: userId,
        displayName,
        initials,
      }))}
      onSelect={selectPerson}
    />
  );
}
