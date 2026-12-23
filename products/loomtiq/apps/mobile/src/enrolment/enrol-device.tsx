import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import {
  SignInError,
  SignInErrorCode,
  readFloorDevice,
  type DeviceCredentialStore,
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
  /** The service accepted the device code and this device has stored it. */
  onEnrolled: () => void;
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
  // A ref, not `step`: a second scan can arrive before the 'checking' step is drawn.
  const checking = useRef(false);
  const closed = useRef(false);
  useEffect(() => {
    // Set again here: strict mode runs the clean-up once before the screen stays.
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const enrolWith = async (deviceCode: string): Promise<EnrolStep> => {
    let device;
    try {
      device = await readFloorDevice({ issuer, deviceCredential: deviceCode });
    } catch (error) {
      return { name: 'asking', problemKey: checkProblem(error) };
    }
    // The person left while the code was checked: they did not ask for this device to be enrolled.
    if (closed.current) {
      return { name: 'asking' };
    }
    try {
      await store.write({ secret: deviceCode });
    } catch {
      return { name: 'asking', problemKey: 'floor.device.codeNotSaved' };
    }
    onEnrolled();
    return { name: 'enrolled', locationLabel: device.locationLabel };
  };

  const takeCode = async (deviceCode: string) => {
    if (checking.current) {
      return;
    }
    checking.current = true;
    setStep({ name: 'checking' });
    setStep(await enrolWith(deviceCode));
    checking.current = false;
  };

  // Only while a code is asked for: the camera prompt can be answered during a check or after it.
  const showCameraRefused = () =>
    setStep((current) =>
      current.name === 'asking'
        ? { name: 'asking', problemKey: 'floor.dock.device.cameraRefused' }
        : current,
    );

  return { step, takeCode, showCameraRefused };
}

function messageOf(step: EnrolStep): MessageKey | undefined {
  switch (step.name) {
    case 'asking':
      return step.problemKey;
    case 'checking':
      return 'floor.device.checking';
    case 'enrolled':
      return 'floor.device.enrolled';
  }
}

/** Speaks a message that appears away from the field: a screen reader stays on the field. */
function useAnnouncement(messageKey: MessageKey | undefined) {
  const { t } = useMobileUi();
  useEffect(() => {
    if (messageKey !== undefined) {
      AccessibilityInfo.announceForAccessibility(t(messageKey));
    }
  }, [messageKey, t]);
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
  const { step, takeCode, showCameraRefused } = useEnrolment(props);
  useAnnouncement(messageOf(step));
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
            onCameraRefused={showCameraRefused}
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
