import { OutlinedAction } from '@loomtiq/mobile-ui';
import type { FloorDeviceState } from '../enrolment/use-floor-device';

export interface TypedSignInActionProps {
  enrolment: FloorDeviceState;
  /** The password page is open. */
  waiting: boolean;
  onPassword: () => void;
  onTypeCode: () => void;
}

/** The password page is open already. */
const ignorePress = () => undefined;

/**
 * The launcher's button for typing an employee ID. An enrolled device takes it with a PIN where the
 * policy allows, and never with a password; a device that is not enrolled has only the password.
 */
export function TypedSignInAction(props: TypedSignInActionProps) {
  const { enrolment, waiting, onPassword, onTypeCode } = props;
  if (waiting) {
    return <OutlinedAction labelKey="shell.signIn.signingIn" onPress={ignorePress} />;
  }
  switch (enrolment.name) {
    case 'enrolled':
      return enrolment.device.codePinAllowed ? (
        <OutlinedAction labelKey="floor.signIn.pinAction" onPress={onTypeCode} />
      ) : null;
    case 'notEnrolled':
      return <OutlinedAction labelKey="floor.signIn.passwordAction" onPress={onPassword} />;
    case 'reading':
    case 'notRead':
      return null;
  }
}
