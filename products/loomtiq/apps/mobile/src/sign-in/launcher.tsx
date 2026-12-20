import type { ReactNode } from 'react';
import { availableLocales } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  BrandHeader,
  LanguageRow,
  LauncherCard,
  LauncherFrame,
  MessageText,
  NoticeLine,
  OutlinedAction,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import type { AppSettings } from '../settings';

export interface LauncherProps {
  device: Pick<AppSettings, 'deviceUnitCode' | 'deviceGateName' | 'deviceIdleMinutes'>;
  connection: Reachability;
  onSignIn: () => void;
  /** The sign-in is open in the browser; a second press does nothing. */
  waiting: boolean;
  failed: boolean;
  /** Set when the last person was signed out for being idle this many minutes. */
  idleSignedOutMinutes?: number;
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
  connection,
  onSignIn,
  waiting,
  failed,
  idleSignedOutMinutes,
  signInCard,
  tapCardRow,
  recentUsers,
}: LauncherProps) {
  const { locale, setLocale } = useMobileUi();
  const pressSignIn = () => {
    if (!waiting) {
      onSignIn();
    }
  };

  return (
    <LauncherFrame
      unitCode={device.deviceUnitCode}
      connection={connection}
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
      <LanguageRow locales={availableLocales} selectedCode={locale} onSelect={setLocale} />
      {failed && <MessageText messageKey="shell.signIn.failed" />}
      {idleSignedOutMinutes !== undefined && (
        <MessageText messageKey="floor.idle.signedOut" values={{ minutes: idleSignedOutMinutes }} />
      )}
      {signInCard && <LauncherCard>{signInCard}</LauncherCard>}
      {tapCardRow}
      {recentUsers}
    </LauncherFrame>
  );
}
