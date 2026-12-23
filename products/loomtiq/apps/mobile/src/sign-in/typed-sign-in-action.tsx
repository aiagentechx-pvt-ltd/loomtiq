import { OutlinedAction } from '@loomtiq/mobile-ui';
import type { FloorDeviceState } from '../enrolment/use-floor-device';

export interface TypedSignInActionProps {
  enrolment: FloorDeviceState;
  /** The password page is open; a second press does nothing. */
  waiting: boolean;
  onPassword: () => void;
  onTypeCode: () => void;
}

/**
 * The launcher's button for typing an employee ID. An enrolled device takes it with a PIN where the
 * policy allows, and never with a password; a device that is not enrolled has only the password.
 */
export function TypedSignInAction(props: TypedSignInActionProps) {
  const { enrolment, waiting, onPassword, onTypeCode } = props;
  if (enrolment.name === 'enrolled' && enrolment.device.codePinAllowed) {
    return <OutlinedAction labelKey="floor.signIn.pinAction" onPress={onTypeCode} />;
  }
  if (enrolment.name !== 'notEnrolled') {
    return null;
  }
  const pressPassword = () => {
    if (!waiting) {
      onPassword();
    }
  };
  return (
    <OutlinedAction
      labelKey={waiting ? 'shell.signIn.signingIn' : 'floor.signIn.passwordAction'}
      onPress={pressPassword}
    />
  );
}
