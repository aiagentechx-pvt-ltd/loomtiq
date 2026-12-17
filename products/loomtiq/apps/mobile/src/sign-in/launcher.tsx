import { FloorFrame, MessageText } from '@loomtiq/mobile-ui';

export interface LauncherProps {
  onSignIn: () => void;
  /** The sign-in is open in the browser; a second press does nothing. */
  waiting: boolean;
  failed: boolean;
}

/** The password route of the floor sign-in. Badge and PIN slot in above the support line later. */
export function Launcher({ onSignIn, waiting, failed }: LauncherProps) {
  const pressSignIn = () => {
    if (!waiting) {
      onSignIn();
    }
  };

  return (
    <FloorFrame
      titleKey="shell.header.brand"
      statusKey={waiting ? 'shell.signIn.signingIn' : 'shell.connection.online'}
      actions={[{ labelKey: 'shell.signIn', onPress: pressSignIn }]}
    >
      <MessageText messageKey="shell.signIn.intro" variant="title" />
      {failed && <MessageText messageKey="shell.signIn.failed" />}
      <MessageText messageKey="floor.signIn.support" variant="support" />
      <MessageText messageKey="floor.signIn.sharedDevice" variant="support" />
    </FloorFrame>
  );
}
