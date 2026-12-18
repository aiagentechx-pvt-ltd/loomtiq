import type { DeviceData } from '@loomtiq/contracts';
import type { AssignmentPlace } from './admin-api';
import type { DeviceApi } from './device-api';
import { DeviceCredentialDialog, type ShownCredential } from './device-credential-dialog';
import { DeviceEnrolDialog } from './device-enrol-dialog';
import { DeviceRevokeDialog } from './device-revoke-dialog';

export interface DeviceDialogsProps {
  api: DeviceApi;
  places: readonly AssignmentPlace[];
  /** Names a device by its branch and place. */
  labelOf: (device: DeviceData | undefined) => string;
  enrolling: boolean;
  credential: ShownCredential | null;
  revoking: DeviceData | null;
  onEnrolClose: () => void;
  onEnrolled: (placeLabel: string, credential: string | null) => void;
  onCredentialClose: () => void;
  onRevokeClose: () => void;
  onRevoked: (device: DeviceData) => void;
}

/** The three dialogs of the screen. Only the ones in use are open. */
export function DeviceDialogs(props: DeviceDialogsProps) {
  const { api, places, labelOf, revoking } = props;
  return (
    <>
      {props.enrolling ? (
        <DeviceEnrolDialog
          api={api}
          places={places}
          onClose={props.onEnrolClose}
          onEnrolled={(device, value) => {
            props.onEnrolled(labelOf(device), value);
          }}
        />
      ) : null}
      {props.credential ? (
        <DeviceCredentialDialog credential={props.credential} onClose={props.onCredentialClose} />
      ) : null}
      <DeviceRevokeDialog
        api={api}
        device={revoking}
        deviceLabel={labelOf(revoking ?? undefined)}
        onClose={props.onRevokeClose}
        onRevoked={props.onRevoked}
      />
    </>
  );
}
