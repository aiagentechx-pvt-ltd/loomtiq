import type { ReactNode } from 'react';
import { availableLocales } from '@loomtiq/i18n';
import {
  BrandHeader,
  LanguageRow,
  LauncherCard,
  LauncherFrame,
  MessageText,
  NoticeLine,
  OutlinedAction,
} from '@loomtiq/mobile-ui';
import type { AppSettings } from '../settings';

/** The language the catalogue speaks until switching language is built. */
const SELECTED_LOCALE = 'en';

export interface LauncherProps {
  device: Pick<AppSettings, 'deviceUnitCode' | 'deviceGateName' | 'deviceIdleMinutes'>;
  onSignIn: () => void;
  /** The sign-in is open in the browser; a second press does nothing. */
  waiting: boolean;
  failed: boolean;
  /** Badge scan. Draws nothing until that feature gives it. */
  signInCard?: ReactNode;
  /** Tap-card row. Draws nothing until that feature gives it. */
  tapCardRow?: ReactNode;
  /** People who signed in recently on this device. Draws nothing until that feature gives it. */
  recentUsers?: ReactNode;
}

/** The signed-out screen, laid out as AUTH-Floor. Badge, tap card and recent users fill their slots later. */
export function Launcher({
  device,
  onSignIn,
  waiting,
  failed,
  signInCard,
  tapCardRow,
  recentUsers,
}: LauncherProps) {
  const pressSignIn = () => {
    if (!waiting) {
      onSignIn();
    }
  };

  return (
    <LauncherFrame
      unitCode={device.deviceUnitCode}
      connection="online"
      header={<BrandHeader unitCode={device.deviceUnitCode} gateName={device.deviceGateName} />}
      footer={
        <>
          <OutlinedAction
            labelKey={waiting ? 'shell.signIn.signingIn' : 'floor.signIn.passwordAction'}
            onPress={pressSignIn}
          />
          <NoticeLine
            messageKey="floor.signIn.idleNotice"
            values={{ minutes: device.deviceIdleMinutes }}
          />
        </>
      }
    >
      <LanguageRow locales={availableLocales} selectedCode={SELECTED_LOCALE} />
      {failed && <MessageText messageKey="shell.signIn.failed" />}
      {signInCard && <LauncherCard>{signInCard}</LauncherCard>}
      {tapCardRow}
      {recentUsers}
    </LauncherFrame>
  );
}
