import { useEffect, useState } from 'react';
import type {
  DeviceCredentialStore,
  FloorDevice,
  Reachability,
  SignInSession,
} from '@loomtiq/mobile-kit';
import { FloorFrame } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import { connectionStatusKey, type ConnectionReport } from '../connection/use-connection';
import { EnrolDevice } from '../enrolment/enrol-device';
import type { useFloorDevice } from '../enrolment/use-floor-device';
import { screenFor, type AppRoute } from '../navigation/routes';
import type { RouteStack } from '../navigation/use-route-stack';
import type { AppSettings } from '../settings';
import { BadgeScanCard } from './badge-scan-card';
import { CodePinForm } from './code-pin-form';
import { EnrolmentNotice } from './enrolment-notice';
import type { FloorSignIn } from './floor-sign-in';
import { Launcher } from './launcher';
import type { PadWait } from './pin-entry';
import { PinStep } from './pin-step';
import { RecentPeople } from './recent-people';
import { signedOutIdle, type Phase, type SignedOutPhase } from './session-phase';
import { SetPinStep } from './set-pin-step';
import { TypedSignInAction } from './typed-sign-in-action';

export interface PhaseScreenProps {
  phase: Phase;
  route: AppRoute;
  routes: Pick<RouteStack, 'push' | 'back' | 'backTo'>;
  session: SignInSession;
  settings: AppSettings;
  /** The idle time in force on this device. */
  idleMinutes: number;
  connection: Reachability;
  report: ConnectionReport;
  deviceStore: DeviceCredentialStore;
  floorDevice: ReturnType<typeof useFloorDevice>;
  floorSignIn: FloorSignIn;
  changePhase: (next: Phase) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onSessionRefused: () => void;
}

/** What the service last said of this device; undefined while it is not enrolled or not read. */
function enrolledDevice({ state }: PhaseScreenProps['floorDevice']): FloorDevice | undefined {
  return state.name === 'enrolled' ? state.device : undefined;
}

/** The empty frame shown while the saved session is checked. */
function CheckingFrame({ connection }: Pick<PhaseScreenProps, 'connection'>) {
  return (
    <FloorFrame titleKey="shell.header.brand" statusKey={connectionStatusKey(connection)}>
      {null}
    </FloorFrame>
  );
}

function LauncherScreen({ phase, ...screen }: PhaseScreenProps & { phase: SignedOutPhase }) {
  const { settings, connection, floorDevice, changePhase, onSignIn } = screen;
  // None while the password page is open, also when an enrolment is found just then: the password
  // sign-in would finish over a PIN step opened from the badge card or a tile.
  const device = phase.waiting ? undefined : enrolledDevice(floorDevice);
  return (
    <Launcher
      device={settings}
      idleMinutes={screen.idleMinutes}
      connection={connection}
      enrolmentNotice={
        <EnrolmentNotice
          enrolment={floorDevice.state}
          waiting={phase.waiting}
          onEnrol={() => changePhase({ name: 'enrolling' })}
          onReadAgain={floorDevice.readAgain}
        />
      }
      signInCard={
        device && (
          <BadgeScanCard
            codePinAllowed={device.codePinAllowed}
            onPerson={(person) => changePhase({ name: 'pin', person })}
          />
        )
      }
      recentUsers={
        device && (
          <RecentPeople
            people={device.recent}
            onPerson={({ userId, displayName }) =>
              changePhase({ name: 'pin', person: { userId }, shownName: displayName })
            }
          />
        )
      }
      footerAction={
        <TypedSignInAction
          enrolment={floorDevice.state}
          waiting={phase.waiting}
          onPassword={onSignIn}
          onTypeCode={() => changePhase({ name: 'typingCode' })}
        />
      }
      failed={phase.failed}
      ended={phase.ended}
    />
  );
}

/** The device was found revoked at a PIN step: only the launcher can say so and enrol it again. */
function LostDevice({ connection, onLost }: { connection: Reachability; onLost: () => void }) {
  useEffect(onLost, [onLost]);
  return <CheckingFrame connection={connection} />;
}

/** The PIN of a named person, or the choice of a new one after a temporary PIN. */
function PinScreen({
  phase,
  ...screen
}: PhaseScreenProps & {
  phase: Extract<Phase, { name: 'pin' | 'settingPin' }>;
  padWait: PadWait;
}) {
  const { settings, connection, floorDevice, floorSignIn, changePhase } = screen;
  const device = enrolledDevice(floorDevice);
  const showLauncher = () => changePhase(signedOutIdle);
  if (device === undefined) {
    return <LostDevice connection={connection} onLost={showLauncher} />;
  }
  const step = {
    unitCode: settings.deviceUnitCode,
    connection,
    pinLength: device.pinLength,
    idleMinutes: screen.idleMinutes,
    padWait: screen.padWait,
  };
  return phase.name === 'pin' ? (
    <PinStep
      {...step}
      shownName={phase.shownName}
      sendPin={(pin) => floorSignIn.sendPin(phase.person, pin)}
      onBack={showLauncher}
    />
  ) : (
    <SetPinStep
      {...step}
      sendNewPin={(newPin) => floorSignIn.sendNewPin(phase.changeTicket, newPin)}
      onLeave={showLauncher}
    />
  );
}

/** The screen for the phase: the checking frame, the route's screen, a sign-in step, or the launcher. */
export function PhaseScreen(props: PhaseScreenProps) {
  const { phase, settings, connection } = props;
  const [waitEndsAt, setWaitEndsAt] = useState(0);
  switch (phase.name) {
    case 'checking':
      return <CheckingFrame connection={connection} />;
    case 'signedIn': {
      const Screen = screenFor(props.route);
      return (
        <FieldApiProvider
          session={props.session}
          settings={settings}
          report={props.report}
          onSessionRefused={props.onSessionRefused}
        >
          <Screen
            route={props.route}
            {...props.routes}
            person={phase.person}
            device={settings}
            connection={connection}
            onSignOut={props.onSignOut}
          />
        </FieldApiProvider>
      );
    }
    case 'enrolling':
      return (
        <EnrolDevice
          store={props.deviceStore}
          issuer={settings.iamIssuer}
          unitCode={settings.deviceUnitCode}
          connection={connection}
          onEnrolled={props.floorDevice.keepEnrolment}
          onClose={() => props.changePhase(signedOutIdle)}
        />
      );
    case 'typingCode':
      return (
        <CodePinForm
          unitCode={settings.deviceUnitCode}
          idleMinutes={props.idleMinutes}
          connection={connection}
          onPerson={(person, shownName) => props.changePhase({ name: 'pin', person, shownName })}
          onBack={() => props.changePhase(signedOutIdle)}
        />
      );
    case 'pin':
    case 'settingPin':
      return <PinScreen {...props} phase={phase} padWait={{ waitEndsAt, setWaitEndsAt }} />;
    case 'signedOut':
      return <LauncherScreen {...props} phase={phase} />;
  }
}
