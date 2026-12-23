import { useEffect, useRef, useState } from 'react';
import type { MessageKey } from '@loomtiq/i18n';
import {
  SignInError,
  SignInErrorCode,
  readFloorDevice,
  type DeviceCredentialStore,
  type FloorDevice,
  type Reachability,
} from '@loomtiq/mobile-kit';
import { FieldButton, FieldCard, FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useBackPress } from '../navigation/use-back-press';
import { FieldScanDock } from '../scan/scan-handling';
import { isDeviceRefused } from './use-floor-device';

export interface EnrolDeviceProps {
  store: DeviceCredentialStore;
  issuer: string;
  unitCode: string;
  connection: Reachability;
  /** The service accepted the credential and this device has stored it. */
  onEnrolled: (credential: string, device: FloorDevice) => void;
  /** Back to the sign-in screen, enrolled or not. */
  onClose: () => void;
}

type EnrolStep =
  | { name: 'asking'; problemKey?: MessageKey }
  | { name: 'checking' }
  | { name: 'enrolled'; locationLabel: string | null };

function checkProblem(error: unknown): MessageKey {
  if (isDeviceRefused(error)) {
    return 'floor.device.codeRefused';
  }
  return error instanceof SignInError && error.code === SignInErrorCode.unreachable
    ? 'floor.device.codeNeedsNetwork'
    : 'floor.device.codeNotChecked';
}

/** Checks a device code with the service, then stores it; a code that is not accepted is never stored. */
function useEnrolment({ store, issuer, onEnrolled }: EnrolDeviceProps) {
  const [step, setStep] = useState<EnrolStep>({ name: 'asking' });
  const checking = useRef(false);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const enrolWith = async (credential: string): Promise<EnrolStep> => {
    let device;
    try {
      device = await readFloorDevice({ issuer, deviceCredential: credential });
    } catch (error) {
      return { name: 'asking', problemKey: checkProblem(error) };
    }
    // The person left while the code was checked: they did not ask for this device to be enrolled.
    if (closed.current) {
      return { name: 'asking' };
    }
    try {
      await store.write({ secret: credential });
    } catch {
      return { name: 'asking', problemKey: 'floor.device.codeNotSaved' };
    }
    onEnrolled(credential, device);
    return { name: 'enrolled', locationLabel: device.locationLabel };
  };

  const takeCode = async (credential: string) => {
    if (checking.current) {
      return;
    }
    checking.current = true;
    setStep({ name: 'checking' });
    setStep(await enrolWith(credential));
    checking.current = false;
  };

  const showProblem = (problemKey: MessageKey) => setStep({ name: 'asking', problemKey });

  return { step, takeCode, showProblem };
}

function EnrolledCard({
  locationLabel,
  onClose,
}: {
  locationLabel: string | null;
  onClose: () => void;
}) {
  return (
    <>
      <FieldCard tone="ok">
        <MessageText messageKey="floor.device.enrolled" variant="title" />
        {locationLabel !== null && (
          <MessageText messageKey="floor.device.place" values={{ place: locationLabel }} />
        )}
      </FieldCard>
      <FieldButton labelKey="floor.device.done" tone="primary" onPress={onClose} />
    </>
  );
}

/**
 * Takes the device code an administrator made, once per handheld. No screen state holds the code
 * after it is entered: the dock clears its field, and it is never shown back.
 */
export function EnrolDevice(props: EnrolDeviceProps) {
  const { t } = useMobileUi();
  const { step, takeCode, showProblem } = useEnrolment(props);
  useBackPress(props.onClose);
  return (
    <FloorFrame
      titleKey="floor.device.enrol"
      placeText={t('floor.status.unit', { unit: props.unitCode })}
      connection={props.connection}
      leading={{ kind: 'back', onPress: props.onClose }}
      dock={
        step.name === 'enrolled' ? undefined : (
          <FieldScanDock
            onScan={takeCode}
            lastCode={undefined}
            placeholderKey="floor.device.codeHint"
            onCameraRefused={() => showProblem('floor.dock.device.cameraRefused')}
          />
        )
      }
    >
      {step.name === 'enrolled' ? (
        <EnrolledCard locationLabel={step.locationLabel} onClose={props.onClose} />
      ) : (
        <MessageText messageKey="floor.device.enrolHint" />
      )}
      {step.name === 'checking' && <MessageText messageKey="floor.device.checking" />}
      {step.name === 'asking' && step.problemKey !== undefined && (
        <FieldCard tone="error">
          <MessageText messageKey={step.problemKey} />
        </FieldCard>
      )}
    </FloorFrame>
  );
}
