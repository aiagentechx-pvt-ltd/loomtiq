import type { useIntentCommandId } from '@loomtiq/ui/form';
import type { DeviceData } from '@loomtiq/contracts';
import type { DeviceApi, DevicePlace } from './device-api';
import { DeviceCredentialDialog, type ShownCredential } from './device-credential-dialog';
import { DeviceEnrolDialog } from './device-enrol-dialog';
import { DeviceRevokeDialog } from './device-revoke-dialog';

export interface DeviceDialogsProps {
  api: DeviceApi;
  /** The active branches a device may be added to. */
  places: readonly DevicePlace[];
  /** Names a device by its branch and place. */
  labelOf: (device: DeviceData | undefined) => string;
  enrolling: boolean;
  /** The enrolment's command id, kept by the screen across closing and reopening the dialog. */
  enrolIntent: ReturnType<typeof useIntentCommandId>;
  credential: ShownCredential | null;
  revoking: DeviceData | null;
  onEnrolClose: () => void;
  onEnrolled: (placeLabel: string, credential: string | null) => void;
  onCredentialClose: () => void;
  onRevokeClose: () => void;
  onRevoked: (device: DeviceData) => void;
  onRevokeStale: (device: DeviceData, changedBy: string) => void;
  onRevokeClosed: () => void;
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
          intents={props.enrolIntent}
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
        onStale={props.onRevokeStale}
        afterClose={props.onRevokeClosed}
      />
    </>
  );
}
