import type { Reachability } from '@loomtiq/mobile-kit';
import { FloorFrame, MessageText } from '@loomtiq/mobile-ui';
import { connectionStatusKey } from '../connection/use-connection';
import type { SignedInPerson } from './signed-in-person';

export interface HomeProps {
  person: SignedInPerson;
  connection: Reachability;
  onSignOut: () => void;
}

/** The placeholder home: who is signed in, and the way out. */
export function Home({ person, connection, onSignOut }: HomeProps) {
  return (
    <FloorFrame
      titleKey="shell.header.brand"
      statusKey={connectionStatusKey(connection)}
      actions={[{ labelKey: 'shell.user.signOut', onPress: onSignOut }]}
    >
      <MessageText messageKey="floor.home.signedIn" variant="title" />
      <MessageText messageKey="shell.signIn.employeeCode" values={{ code: person.employeeCode }} />
    </FloorFrame>
  );
}
