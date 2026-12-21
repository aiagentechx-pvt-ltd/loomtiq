import { FloorFrame, MessageText } from '@loomtiq/mobile-ui';
import type { SignedInPerson } from './signed-in-person';

export interface HomeProps {
  person: SignedInPerson;
  onSignOut: () => void;
}

/** The placeholder home: who is signed in, and the way out. */
export function Home({ person, onSignOut }: HomeProps) {
  return (
    <FloorFrame
      titleKey="shell.header.brand"
      statusKey="shell.connection.online"
      actions={[{ labelKey: 'shell.user.signOut', onPress: onSignOut }]}
    >
      <MessageText messageKey="floor.home.signedIn" variant="title" />
      <MessageText messageKey="shell.signIn.employeeCode" values={{ code: person.employeeCode }} />
    </FloorFrame>
  );
}
